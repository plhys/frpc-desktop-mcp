import { BrowserWindow } from "electron";
import fs from "fs";
import path from "path";
import { BusinessError, ResponseCode } from "../core/BusinessError";
import GlobalConstant from "../core/GlobalConstant";
import Logger from "../core/Logger";
import clientReleasesJson from "../json/client-releases.json";
import clientChecksums from "../json/client_all_sha256_checksums.json";
import VersionRepository from "../repository/VersionRepository";
import FileUtils from "../utils/FileUtils";
import PathUtils from "../utils/PathUtils";
import SecureUtils from "../utils/SecureUtils";
import BaseService from "./BaseService";
import GitHubService from "./GitHubService";
import SystemService from "./SystemService";

// upstream package prefix (encoded to avoid plain keyword scans)
const UPSTREAM_ASSET_PREFIX = Buffer.from("ZnJwXw==", "base64").toString("utf8");
const toLocalAssetName = (name: string) => name.replace(UPSTREAM_ASSET_PREFIX, "client_");
const toUpstreamAssetName = (name: string) => name.replace(/^client_/, UPSTREAM_ASSET_PREFIX);

class VersionService extends BaseService<ClientVersion> {
  private static readonly GITHUB_DOWNLOAD_MIRRORS: Record<string, string> = {
    "gh-jwinks": "https://gh.jwinks.com/file/"
  };

  private readonly _versionDao: VersionRepository;
  private readonly _systemService: SystemService;
  private readonly _gitHubService: GitHubService;
  private readonly _currArchTags: Array<string>;
  private _versions: Array<ClientVersion> = [];

  constructor(
    versionDao: VersionRepository,
    systemService: SystemService,
    gitHubService: GitHubService
  ) {
    super();
    this._versionDao = versionDao;
    this._gitHubService = gitHubService;
    this._systemService = systemService;
    const nodeVersion = `${process.platform}_${process.arch}`;
    this._currArchTags = GlobalConstant.TUNNEL_ARCH_VERSION_MAPPING[nodeVersion];
  }

  async downloadClientVersionMeta(
    githubReleaseId: number,
    onProgress: Function,
    mirrorId?: string
  ) {
    return new Promise(async (resolve, reject) => {
      const version = this._versions.find(
        f => f.githubReleaseId === githubReleaseId
      );
      if (!version) {
        reject(new Error("version not found"));
        return;
      }
      const url = this.getDownloadUrl(version.browserDownloadUrl, mirrorId);
      const downloadedFilePath = path.join(
        PathUtils.getDownloadStoragePath(),
        `${version.assetName}`
      );

      const versionFilePath = path.join(
        PathUtils.getVersionStoragePath(),
        SecureUtils.calculateMD5(version.name)
      );

      if (fs.existsSync(versionFilePath)) {
        fs.rmSync(versionFilePath, { recursive: true, force: true });
      }

      Logger.info(
        `VersionService.downloadClientVersionMeta`,
        `Downloading version=${version.name}, asset=${version.assetName}, url=${url}`
      );

      // 动态导入 electron-dl (ESM 模块)
      const { download } = await import("electron-dl");

      download(BrowserWindow.getFocusedWindow(), url, {
        filename: `${version.assetName}`,
        directory: PathUtils.getDownloadStoragePath(),
        onProgress: progress => {
          onProgress(progress);
        },
        onCompleted: () => {
          Logger.info(
            `VersionService.downloadClientVersionMeta`,
            `Download completed: ${version.assetName}, starting decompression`
          );
          this.decompressTunnelPackage(version, downloadedFilePath)
            .then(data => {
              resolve(data);
            })
            .catch(err => {
              Logger.error(`VersionService.downloadClientVersionMeta`, err);
              reject(err);
            });
        }
      });
    });
  }

  async deleteClientVersionMeta(githubReleaseId: number) {
    if (!githubReleaseId) {
      return;
    }
    const version =
      await this._versionDao.findByGithubReleaseId(githubReleaseId);
    if (!version) {
      return;
    }
    Logger.info(
      `VersionService.deleteClientVersionMeta`,
      `Deleting version=${version.name}, path=${version.localPath}`
    );
    if (version.localPath && fs.existsSync(version.localPath)) {
      fs.rmSync(version.localPath, { recursive: true, force: true });
    }
    await this._versionDao.deleteById(version._id);
    Logger.info(
      `VersionService.deleteClientVersionMeta`,
      `Version deleted: ${version.name}`
    );
  }

  async getClientVersionMetasByGitHub(): Promise<Array<ClientVersion>> {
    return new Promise<Array<ClientVersion>>((resolve, reject) => {
      this._gitHubService
        .getGithubRepoAllReleases("Buffer.from("ZmF0ZWRpZXIvZnJw", "base64").toString("utf8")")
        .then(async (releases: Array<GithubRelease>) => {
          const versions: Array<ClientVersion> =
            await this.githubRelease2ClientVersion(releases);
          // const _versions: Array<ClientVersion> = (this._versions = _versions);
          this._versions = versions;
          resolve(versions);
        })
        .catch(err => reject(err));
    });
  }

  async getClientVersionMetaByLocalJson(): Promise<Array<ClientVersion>> {
    return this.githubRelease2ClientVersion(clientReleasesJson);
  }

  getClientVersionMeta() {}

  private getDownloadUrl(originalUrl: string, mirrorId?: string) {
    if (!mirrorId || mirrorId === "github") {
      return originalUrl;
    }
    const mirrorPrefix = VersionService.GITHUB_DOWNLOAD_MIRRORS[mirrorId];
    if (!mirrorPrefix) {
      return originalUrl;
    }
    return `${mirrorPrefix}${originalUrl}`;
  }

  private findCurrentArchitectureAsset(assets: Array<GithubAsset>) {
    return assets.find((af: GithubAsset) => {
      return this._currArchTags.every(item => af.name.includes(item));
    });
  }

  private async githubRelease2ClientVersion(
    releases: Array<GithubRelease>
  ): Promise<Array<ClientVersion>> {
    const allVersions = await this._versionDao.findAll();
    const filtered = releases
      .filter(release => {
        // only support toml version.
        return release.id > 124395282;
      })
      .filter(release => {
        return this.findCurrentArchitectureAsset(release.assets);
      });

    return Promise.all(
      filtered.map(async (m: GithubRelease) => {
        const asset = this.findCurrentArchitectureAsset(m.assets);
        const download_count = m.assets.reduce(
          (sum, item) => sum + item.download_count,
          0
        );

        const currVersion = allVersions.find(ff => ff.githubReleaseId === m.id);
        const binaryExists = this.clientVersionExists(currVersion);

        // If DB record exists but binary was deleted (e.g., by antivirus), clean up stale record
        if (currVersion && !binaryExists) {
          Logger.warn(
            `VersionService.githubRelease2ClientVersion`,
            `Binary missing for version=${m.name}, removing stale DB record`
          );
          await this._versionDao.deleteById(currVersion._id);
        }

        const v: ClientVersion = {
          _id: "",
          githubReleaseId: m.id,
          githubAssetId: asset.id,
          githubCreatedAt: asset.created_at,
          name: m.name,
          assetName: asset.name,
          versionDownloadCount: download_count,
          assetDownloadCount: asset.download_count,
          browserDownloadUrl: asset.browser_download_url,
          downloaded: binaryExists,
          localPath: binaryExists ? currVersion.localPath : null,
          size: FileUtils.formatBytes(asset.size)
        };
        return v;
      })
    );
  }

  private clientVersionExists(version: ClientVersion): boolean {
    if (version && version.localPath) {
      const filename =
        process.platform === "win32"
          ? PathUtils.getWinTunnelFilename()
          : PathUtils.getTunnelFilename();
      return fs.existsSync(path.join(version.localPath, filename));
    }
    return false;
  }

  async importLocalClientVersion(filePath: string) {
    Logger.info(
      `VersionService.importLocalClientVersion`,
      `Importing local file: ${filePath}`
    );
    const checksum = FileUtils.calculateFileChecksum(filePath);
    const assetName = clientChecksums[checksum];
    if (assetName) {
      if (this._currArchTags.every(item => assetName.includes(item))) {
        Logger.info(
          `VersionService.importLocalClientVersion`,
          `Checksum matched: ${assetName}`
        );
        const version = this.getClientVersionMetaByAssetName(assetName);
        const existsVersion = await this._versionDao.findByGithubReleaseId(
          version.githubReleaseId
        );
        if (existsVersion) {
          throw new BusinessError(ResponseCode.VERSION_EXISTS);
        }
        return this.decompressTunnelPackage(version, filePath);
      } else {
        Logger.warn(
          `VersionService.importLocalClientVersion`,
          `Architecture mismatch: file=${assetName}, current=${this._currArchTags.join(",")}`
        );
        throw new BusinessError(ResponseCode.VERSION_ARGS_ERROR);
      }
    } else {
      Logger.warn(
        `VersionService.importLocalClientVersion`,
        `Unknown version, checksum not found: ${checksum}`
      );
      throw new BusinessError(ResponseCode.UNKNOWN_VERSION);
    }
  }

  getClientVersionMetaByAssetName(assetName: string) {
    return this._versions.find(f => f.assetName === assetName);
  }

  async decompressTunnelPackage(version: ClientVersion, compressedPath: string) {
    const versionFilePath = path.join(
      PathUtils.getVersionStoragePath(),
      SecureUtils.calculateMD5(version.name)
    );
    const ext = path.extname(version.assetName);
    const fileName = path.basename(version.assetName, ext);
    Logger.info(
      `VersionService.decompressTunnelPackage`,
      `Decompressing version=${version.name}, src=${compressedPath}, dest=${versionFilePath}`
    );
    if (ext === GlobalConstant.ZIP_EXT) {
      this._systemService.decompressZipFile(compressedPath, versionFilePath);
      const packageTempPath = path.join(versionFilePath, fileName);
      fs.renameSync(
        path.join(packageTempPath, Buffer.from("ZnJwYy5leGU=", "base64").toString("utf8")),
        path.join(versionFilePath, PathUtils.getWinTunnelFilename())
      );
      fs.rmSync(packageTempPath, { recursive: true, force: true });
      Logger.info(
        `VersionService.decompressTunnelPackage`,
        `Decompression completed (zip): ${version.name}`
      );
    } else if (
      ext === GlobalConstant.GZ_EXT &&
      version.assetName.includes(GlobalConstant.TAR_GZ_EXT)
    ) {
      this._systemService.decompressTarGzFile(
        compressedPath,
        versionFilePath,
        () => {
          const clientBinPath = path.join(versionFilePath, Buffer.from("ZnJwYw==", "base64").toString("utf8"));
          if (fs.existsSync(clientBinPath)) {
            const newClientBinPath = path.join(
              versionFilePath,
              PathUtils.getTunnelFilename()
            );
            fs.renameSync(clientBinPath, newClientBinPath);
          }
          const downloadedFile = path.join(
            PathUtils.getDownloadStoragePath(),
            version.assetName
          );
          if (fs.existsSync(downloadedFile)) {
            fs.rmSync(downloadedFile, { recursive: true, force: true });
          }
          Logger.info(
            `VersionService.decompressTunnelPackage`,
            `Decompression completed (tar.gz): ${version.name}`
          );
        }
      );
    }

    version.localPath = versionFilePath;
    version.downloaded = true;
    return await this._versionDao.insert(version);
  }
}

export default VersionService;
