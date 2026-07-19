import SecureUtils from "./SecureUtils";

import { app } from "electron";
import path from "path";
import FileUtils from "./FileUtils";

class PathUtils {
  public static getDownloadStoragePath() {
    const result = path.join(PathUtils.getAppData(), "download");
    FileUtils.mkdir(result);
    return result;
  }

  public static getVersionStoragePath() {
    const result = path.join(
      PathUtils.getAppData(),
      SecureUtils.calculateMD5(Buffer.from("ZnJwYw==", "base64").toString("utf8"))
    );
    FileUtils.mkdir(result);
    return result;
  }

  public static getConfigStoragePath() {
    const result = path.join(
      PathUtils.getAppData(),
      // SecureUtils.calculateMD5("config")
      "config"
    );
    FileUtils.mkdir(result);
    return result;
  }

  public static getTunnelFilename() {
    return SecureUtils.calculateMD5(Buffer.from("ZnJwYw==", "base64").toString("utf8"));
  }

  public static getWinTunnelFilename() {
    return SecureUtils.calculateMD5(Buffer.from("ZnJwYw==", "base64").toString("utf8")) + ".exe";
  }

  public static getAppData() {
    return app.getPath("userData");
  }

  public static getDataBaseStoragePath() {
    const result = path.join(PathUtils.getAppData(), "db");
    FileUtils.mkdir(result);
    return result;
  }

  public static getTomlConfigFilePath() {
    return path.join(
      PathUtils.getConfigStoragePath(),
      SecureUtils.calculateMD5(Buffer.from("ZnJwYw==", "base64").toString("utf8")) + ".toml"
    );
  }

  public static getTunnelLogStoragePath() {
    const result = path.join(PathUtils.getAppData(), "log");
    FileUtils.mkdir(result);
    return result;
  }

  public static getTunnelLogFilePath() {
    return path.join(
      PathUtils.getTunnelLogStoragePath(),
      SecureUtils.calculateMD5(Buffer.from("ZnJwYy1sb2c=", "base64").toString("utf8")) + ".log"
    );
  }

  public static getAppLogFilePath() {
    return path.join(app.getPath("logs"), "main.log");
  }
}

export default PathUtils;
