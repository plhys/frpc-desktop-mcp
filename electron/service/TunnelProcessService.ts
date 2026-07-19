import { exec, execSync, spawn } from "child_process";
import { app, BrowserWindow, Notification } from "electron";
import fs from "fs";
import path from "path";
import treeKill from "tree-kill";
import BeanFactory from "../core/BeanFactory";
import { BusinessError, ResponseCode } from "../core/BusinessError";
import GlobalConstant from "../core/GlobalConstant";
import Logger from "../core/Logger";
import VersionRepository from "../repository/VersionRepository";
import NetUtils from "../utils/NetUtils";
import PathUtils from "../utils/PathUtils";
import ResponseUtils from "../utils/ResponseUtils";
import ServerService from "./ServerService";
import SystemService from "./SystemService";

// Fixed paths with no spaces so sudoers matching is unambiguous
const MAC_LAUNCHER_PATH = "/usr/local/bin/cloud-to-local-launcher";
const MAC_SUDOERS_FILE = "/etc/sudoers.d/cloud-to-local";

// Error patterns that indicate tunnel failed to connect to server
const TUNNEL_ERROR_PATTERNS = [
  "connect to server error",
  "login to server failed"
];
// Success patterns that indicate tunnel connected successfully
const TUNNEL_SUCCESS_PATTERNS = [
  "login to server success",
  "start proxy success",
  "proxy added success"
];
const DISCONNECT_NOTIFICATION_COOLDOWN_MS = 60 * 1000;
const TUNNEL_RECOVERY_COOLDOWN_MS = 10 * 1000;

class TunnelProcessService {
  private readonly _serverService: ServerService;
  private readonly _systemService: SystemService;
  private readonly _versionRepository: VersionRepository;
  private _tunnelProcess: any;
  private _tunnelProcessListener: any;
  private _tunnelLastStartTime: number = -1;
  private _notification: number = -1;
  private _tunnelRecoveryChecking = false;
  private _tunnelLastRecoveryTime = -1;

  constructor() {
    this._serverService = BeanFactory.getBean("serverService");
    this._systemService = BeanFactory.getBean("systemService");
    this._versionRepository = BeanFactory.getBean("versionRepository");
  }

  /**
   * Check whether the one-time macOS privileged helper is installed.
   * The helper is a launcher script at a fixed path covered by a sudoers NOPASSWD rule,
   * so subsequent tunnel launches require no password prompt.
   */
  private isMacHelperReady(): boolean {
    return fs.existsSync(MAC_LAUNCHER_PATH) && fs.existsSync(MAC_SUDOERS_FILE);
  }

  /**
   * Install the macOS privileged helper (one-time, shows a single password dialog).
   * Writes a launcher script to /usr/local/bin and a sudoers NOPASSWD rule so that
   * tunnel can be started/stopped without further password prompts.
   */
  private async installMacHelper(): Promise<void> {
    // Launcher script: accepts "start <binary> <config>" or "stop <pid>"
    const launcherContent = [
      "#!/bin/bash",
      'ACTION="$1"',
      'if [ "$ACTION" = "start" ]; then',
      '  "$2" -c "$3" &',
      "  echo $!",
      'elif [ "$ACTION" = "stop" ]; then',
      '  kill "$2"',
      "fi",
      ""
    ].join("\n");

    const tempLauncher = "/tmp/cloud_to_local_launcher_setup.sh";
    const username = process.env.USER || "ALL";
    const tempSudoers = "/tmp/cloud_to_local_sudoers_setup";

    fs.writeFileSync(tempLauncher, launcherContent, { mode: 0o644 });
    fs.writeFileSync(
      tempSudoers,
      `${username} ALL=(ALL) NOPASSWD: ${MAC_LAUNCHER_PATH}\n`,
      { mode: 0o644 }
    );

    // All paths (/tmp/..., /usr/local/bin/..., /etc/...) contain no spaces,
    // so no quoting is needed inside the AppleScript string literal.
    const installCmd = [
      `mkdir -p /usr/local/bin`,
      `cp ${tempLauncher} ${MAC_LAUNCHER_PATH}`,
      `chmod 755 ${MAC_LAUNCHER_PATH}`,
      `chown root:wheel ${MAC_LAUNCHER_PATH}`,
      `cp ${tempSudoers} ${MAC_SUDOERS_FILE}`,
      `chmod 440 ${MAC_SUDOERS_FILE}`,
      `chown root:wheel ${MAC_SUDOERS_FILE}`
    ].join(" && ");

    Logger.info(
      "TunnelProcessService.installMacHelper",
      "Installing privileged helper (one-time password prompt)"
    );

    await new Promise<void>((resolve, reject) => {
      exec(
        `osascript -e 'do shell script "${installCmd}" with administrator privileges'`,
        err => {
          if (err) reject(err);
          else resolve();
        }
      );
    });

    Logger.info(
      "TunnelProcessService.installMacHelper",
      `Privileged helper installed successfully: launcher=${MAC_LAUNCHER_PATH}`
    );
  }

  isRunning(): boolean {
    if (!this._tunnelProcess) {
      // 尝试在 macOS/Linux 上探测外部已存在的 tunnel 进程（应用重启后的残留进程）
      try {
        if (process.platform !== "win32") {
          const processName = PathUtils.getTunnelFilename();
          const stdout = execSync(`pgrep -x ${processName}`).toString().trim();
          if (stdout) {
            const pid = parseInt(stdout.split("\n")[0], 10);
            if (!Number.isNaN(pid)) {
              this._tunnelProcess = { pid };
              if (this._tunnelLastStartTime === -1) {
                this._tunnelLastStartTime = Date.now();
              }
            }
          }
        } else {
          const processName = PathUtils.getWinTunnelFilename();
          const stdout = execSync(
            `tasklist /FI "IMAGENAME eq ${processName}" /FO CSV`
          ).toString();
          const lines = stdout.split("\n").filter(Boolean);

          if (lines.length > 1) {
            const info = lines[1]
              .split('","')
              .map(s => s.replace(/(^"|"$)/g, ""));
            const pid = parseInt(info[1], 10);
            if (!Number.isNaN(pid)) {
              this._tunnelProcess = { pid };
              if (this._tunnelLastStartTime === -1) {
                this._tunnelLastStartTime = Date.now();
              }
            }
          }
        }
      } catch (e) {
        // 忽略未找到进程的错误
      }

      if (!this._tunnelProcess) {
        return false;
      }
    }
    try {
      process.kill(this._tunnelProcess.pid, 0);
      return true;
    } catch (err: any) {
      // EPERM means process exists but we lack permission (e.g. root-owned on macOS)
      if (err.code === "EPERM") {
        return true;
      }
      return false;
    }
  }

  get tunnelLastStartTime(): number {
    return this._tunnelLastStartTime;
  }

  /**
   * Read the last portion of the tunnel log file and detect connection errors.
   * Scans backward through recent lines:
   * - Returns the error message if the last relevant line is an error
   * - Returns null if a success line appears after any errors (reconnected)
   * - Returns null if no relevant lines found
   */
  readTunnelConnectionError(): string | null {
    const logPath = PathUtils.getTunnelLogFilePath();
    if (!fs.existsSync(logPath) || this._tunnelLastStartTime === -1) {
      return null;
    }
    try {
      const stat = fs.statSync(logPath);
      if (stat.size === 0) return null;
      const readSize = Math.min(stat.size, 8192);
      const buf = Buffer.alloc(readSize);
      const fd = fs.openSync(logPath, "r");
      fs.readSync(fd, buf, 0, readSize, stat.size - readSize);
      fs.closeSync(fd);
      const lines = buf
        .toString("utf-8")
        .split("\n")
        .filter(l => l.trim());
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (TUNNEL_SUCCESS_PATTERNS.some(p => line.includes(p))) {
          return null;
        }
        const errorPattern = TUNNEL_ERROR_PATTERNS.find(p => line.includes(p));
        if (errorPattern) {
          const match = line.match(new RegExp(`${errorPattern}.*`));
          return match ? match[0].trim() : line.trim();
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async startTunnelProcess() {
    if (this.isRunning()) {
      Logger.info(
        `TunnelProcessService.startTunnelProcess`,
        `Already running, pid: ${this._tunnelProcess.pid}`
      );
      return;
    }
    if (!(await this._serverService.hasServerConfig())) {
      throw new BusinessError(ResponseCode.NOT_CONFIG);
    }
    const config = await this._serverService.getServerConfig();

    const version = await this._versionRepository.findByGithubReleaseId(
      config.clientVersionId
    );
    if (!version) {
      throw new BusinessError(ResponseCode.NOT_FOUND_VERSION);
    }

    // Check binary actually exists (may have been deleted by antivirus)
    const tunnelFilename =
      process.platform === "win32"
        ? PathUtils.getWinTunnelFilename()
        : PathUtils.getTunnelFilename();
    const tunnelBinaryPath = path.join(version.localPath, tunnelFilename);
    if (!fs.existsSync(tunnelBinaryPath)) {
      Logger.warn(
        `TunnelProcessService.startTunnelProcess`,
        `Binary not found at ${tunnelBinaryPath}, removing stale DB record`
      );
      await this._versionRepository.deleteById(version._id);
      throw new BusinessError(ResponseCode.NOT_FOUND_VERSION);
    }

    Logger.info(
      `TunnelProcessService.startTunnelProcess`,
      `Starting tunnel. version=${version.name}, platform=${process.platform}/${process.arch}, localPath=${version.localPath}`
    );

    if (config.webServer.port) {
      const isPortInUse = await NetUtils.checkPortInUse(
        config.webServer.port,
        "127.0.0.1"
      );
      if (isPortInUse) {
        Logger.warn(
          `TunnelProcessService.startTunnelProcess`,
          `Web Server Port ${config.webServer.port} is already in use`
        );
        throw new BusinessError(ResponseCode.WEB_SERVER_PORT_IN_USE);
      }
    }

    const configPath = PathUtils.getTomlConfigFilePath();
    await this._serverService.genTomlConfig(configPath);

    Logger.debug(
      `TunnelProcessService.startTunnelProcess`,
      `Config generated at: ${configPath}`
    );

    if (process.platform === "darwin") {
      // macOS: use the privileged helper (installed once) so no per-launch password prompt
      if (!this.isMacHelperReady()) {
        await this.installMacHelper();
      }

      // Pre-create the log file as the current user so tunnel (running as root)
      // appends to it without changing ownership, keeping it readable by this app.
      const logFilePath = PathUtils.getTunnelLogFilePath();
      if (!fs.existsSync(logFilePath)) {
        fs.writeFileSync(logFilePath, "", { mode: 0o644 });
      }

      const tunnelBinary = path.join(
        version.localPath,
        PathUtils.getTunnelFilename()
      );

      Logger.info(
        `TunnelProcessService.startTunnelProcess`,
        `macOS: launching via sudo -n ${MAC_LAUNCHER_PATH}, binary=${tunnelBinary}`
      );

      // sudo -n is non-interactive; NOPASSWD sudoers rule allows this without a prompt
      const pidStr = await new Promise<string>((resolve, reject) => {
        exec(
          `sudo -n "${MAC_LAUNCHER_PATH}" start "${tunnelBinary}" "${configPath}"`,
          (err, stdout) => {
            if (err) reject(err);
            else resolve(stdout.trim());
          }
        );
      });

      const pid = parseInt(pidStr, 10);
      if (!isNaN(pid)) {
        this._tunnelProcess = { pid };
        Logger.info(
          `TunnelProcessService.startTunnelProcess`,
          `tunnel client started successfully (macOS), pid=${pid}`
        );
      } else {
        Logger.warn(
          `TunnelProcessService.startTunnelProcess`,
          `tunnel started but pid is invalid: "${pidStr}"`
        );
      }
      this._tunnelLastStartTime = Date.now();
      return;
    }

    let command = "";
    if (process.platform === "win32") {
      command = `${PathUtils.getWinTunnelFilename()} -c "${configPath}"`;
    } else {
      command = `./${PathUtils.getTunnelFilename()} -c "${configPath}"`;
    }

    let tunnelStdout = "";
    let tunnelStderr = "";
    this._tunnelProcess = spawn(command, {
      cwd: version.localPath,
      shell: true
    });
    this._tunnelLastStartTime = Date.now();
    Logger.info(
      `TunnelProcessService.startTunnelProcess`,
      `tunnel client started successfully, pid=${this._tunnelProcess.pid}`
    );

    this._tunnelProcess.stdout.on("data", data => {
      const message = data.toString();
      tunnelStdout += message;
      Logger.debug(`TunnelProcessService.startTunnelProcess`, `stdout: ${message}`);
    });

    this._tunnelProcess.stderr.on("data", data => {
      const message = data.toString();
      tunnelStderr += message;
      Logger.warn(`TunnelProcessService.startTunnelProcess`, `stderr: ${message}`);
    });

    this._tunnelProcess.on("error", error => {
      Logger.error(`TunnelProcessService.startTunnelProcess`, error);
    });

    this._tunnelProcess.on("exit", (code, signal) => {
      const exitMessage = [
        `tunnel exited, code=${code}, signal=${signal}`,
        tunnelStderr.trim() ? `stderr: ${tunnelStderr.trim()}` : "",
        tunnelStdout.trim() ? `stdout: ${tunnelStdout.trim()}` : ""
      ]
        .filter(Boolean)
        .join("\n");
      if (code && code !== 0) {
        Logger.error(
          `TunnelProcessService.startTunnelProcess`,
          new Error(exitMessage)
        );
      } else {
        Logger.warn(`TunnelProcessService.startTunnelProcess`, exitMessage);
      }
      this._tunnelProcess = null;
    });
  }

  async stopTunnelProcess() {
    if (this._tunnelProcess && this.isRunning()) {
      const pid = this._tunnelProcess.pid;
      Logger.info(
        `TunnelProcessService.stopTunnelProcess`,
        `Stopping tunnel, pid=${pid}`
      );

      if (process.platform === "darwin") {
        // macOS: tunnel runs as root; use the privileged helper to kill it
        try {
          await new Promise<void>((resolve, reject) => {
            exec(`sudo -n "${MAC_LAUNCHER_PATH}" stop ${pid}`, err => {
              if (err) reject(err);
              else resolve();
            });
          });
          Logger.info(
            `TunnelProcessService.stopTunnelProcess`,
            `tunnel stopped successfully (macOS), pid=${pid}`
          );
        } catch (e) {
          Logger.error(`TunnelProcessService.stopTunnelProcess`, e as Error);
        }
        this._tunnelProcess = null;
        this._tunnelLastStartTime = -1;
        this._notification = -1;
        this._tunnelRecoveryChecking = false;
        this._tunnelLastRecoveryTime = -1;
        return;
      }

      treeKill(pid, (error: Error) => {
        if (error) {
          Logger.error(`TunnelProcessService.stopTunnelProcess`, error);
          throw error;
        } else {
          Logger.info(
            `TunnelProcessService.stopTunnelProcess`,
            `tunnel stopped successfully, pid=${pid}`
          );
          this._tunnelProcess = null;
          this._tunnelLastStartTime = -1;
          this._notification = -1;
          this._tunnelRecoveryChecking = false;
          this._tunnelLastRecoveryTime = -1;
        }
      });
    }
  }

  async reloadTunnelProcess() {
    if (!this.isRunning()) {
      return;
    }
    const config = await this._serverService.getServerConfig();
    if (!config) {
      throw new BusinessError(ResponseCode.NOT_CONFIG);
    }
    const version = await this._versionRepository.findByGithubReleaseId(
      config.clientVersionId
    );
    const configPath = PathUtils.getTomlConfigFilePath();
    await this._serverService.genTomlConfig(configPath);
    let command = "";
    if (process.platform === "win32") {
      command = `${PathUtils.getWinTunnelFilename()} reload -c "${configPath}"`;
    } else {
      command = `./${PathUtils.getTunnelFilename()} reload -c "${configPath}"`;
    }
    Logger.info(
      `TunnelProcessService.reloadTunnelProcess`,
      `Reloading tunnel config, pid=${this._tunnelProcess?.pid}`
    );
    exec(
      command,
      {
        cwd: version.localPath
      },
      (error, stdout, stderr) => {
        if (error) {
          Logger.error(`TunnelProcessService.reloadTunnelProcess`, error);
          return;
        }
        if (stderr) {
          Logger.debug(
            `TunnelProcessService.reloadTunnelProcess`,
            `stderr: ${stderr}`
          );
        }
        if (stdout) {
          Logger.debug(
            `TunnelProcessService.reloadTunnelProcess`,
            `stdout: ${stdout}`
          );
        }
        Logger.info(
          `TunnelProcessService.reloadTunnelProcess`,
          `tunnel config reloaded successfully`
        );
      }
    );
  }

  async tunnelProcessGuardian() {
    Logger.info(
      `TunnelProcessService.tunnelProcessGuardian`,
      `Guardian started, interval=${GlobalConstant.TUNNEL_PROCESS_STATUS_CHECK_INTERVAL}s`
    );
    setInterval(async () => {
      if (this._tunnelRecoveryChecking) {
        return;
      }
      const running = this.isRunning();
      if (!running && this._tunnelLastStartTime !== -1) {
        const now = Date.now();
        if (
          this._tunnelLastRecoveryTime !== -1 &&
          now - this._tunnelLastRecoveryTime < TUNNEL_RECOVERY_COOLDOWN_MS
        ) {
          return;
        }
        this._tunnelRecoveryChecking = true;
        this._tunnelLastRecoveryTime = now;
        try {
          const netStatus = await this._systemService.checkInternetConnect();
          if (netStatus) {
            await this.startTunnelProcess();
            Logger.info(
              `TunnelProcessService.tunnelProcessGuardian`,
              `Network restored, tunnel process restarted.`
            );
          } else {
            Logger.warn(
              `TunnelProcessService.tunnelProcessGuardian`,
              `tunnel is not running and network is unreachable, waiting for recovery.`
            );
          }
        } catch (error) {
          Logger.error(
            `TunnelProcessService.tunnelProcessGuardian`,
            error as Error
          );
        } finally {
          this._tunnelRecoveryChecking = false;
        }
      }
    }, GlobalConstant.TUNNEL_PROCESS_STATUS_CHECK_INTERVAL * 1000);
  }

  watchTunnelProcess(listenerParam: ListenerParam) {
    this._tunnelProcessListener = setInterval(() => {
      const running = this.isRunning();
      if (!running) {
        const now = Date.now();
        const canNotify =
          this._notification === -1 ||
          now - this._notification >= DISCONNECT_NOTIFICATION_COOLDOWN_MS;
        if (this._tunnelLastStartTime !== -1 && canNotify) {
          Logger.warn(
            `TunnelProcessService.watchTunnelProcess`,
            `tunnel process exited unexpectedly (lastStartTime=${this._tunnelLastStartTime})`
          );
          new Notification({
            title: app.getName(),
            body: "Connection lost, please check the logs for details."
          }).show();
          this._notification = now;
        }
      } else {
        this._notification = -1;
      }
      const connectionError = running ? this.readTunnelConnectionError() : null;
      const win: BrowserWindow = BeanFactory.getBean("win");
      if (win && !win.isDestroyed()) {
        win.webContents.send(
          listenerParam.channel,
          ResponseUtils.success({
            running: running,
            lastStartTime: this._tunnelLastStartTime,
            connectionError
          })
        );
      }
    }, GlobalConstant.TUNNEL_PROCESS_STATUS_CHECK_INTERVAL * 1000);
  }
}

export default TunnelProcessService;
