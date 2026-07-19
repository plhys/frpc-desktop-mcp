type DesktopProxy = ProxyRuleConfig & {};

interface BaseEntity {
  _id: string;
}

interface SystemConfiguration {
  launchAtStartup: boolean;
  silentStartup: boolean;
  autoConnectOnStartup: boolean;
  language: string;
}

type DesktopServer = BaseEntity &
  CommonTunnelConfig & {
    clientVersionId: number;
    multiuser: boolean;
    // system: any;
  };

type ClientVersion = BaseEntity & {
  githubReleaseId: number;
  githubAssetId: number;
  githubCreatedAt: string;
  name: string;
  assetName: string;
  versionDownloadCount: number;
  assetDownloadCount: number;
  browserDownloadUrl: string;
  downloaded: boolean;
  localPath: string;
  size: string;
};

type OpenSourceDesktopServer = DesktopServer & {
  system: SystemConfiguration;
};

type ProxyRule = BaseEntity & ProxyRuleConfig & {
  status: number; // 0: disable 1: enable
};