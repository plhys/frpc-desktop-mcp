export const ipcRouters: IpcRouters = {
  SERVER: {
    saveConfig: {
      path: "server/saveConfig",
      controller: "configController.saveConfig"
    },
    getServerConfig: {
      path: "server/getServerConfig",
      controller: "configController.getServerConfig"
    },
    resetAllConfig: {
      path: "server/resetAllConfig",
      controller: "configController.resetAllConfig"
    },
    exportConfig: {
      path: "server/exportConfig",
      controller: "configController.exportConfig"
    },
    importTomlConfig: {
      path: "server/importTomlConfig",
      controller: "configController.importTomlConfig"
    },
    getLanguage: {
      path: "server/getLanguage",
      controller: "configController.getLanguage"
    },
    saveLanguage: {
      path: "server/saveLanguage",
      controller: "configController.saveLanguage"
    }
  },
  LOG: {
    getTunnelLogContent: {
      path: "log/getTunnelLogContent",
      controller: "logController.getTunnelLogContent"
    },
    getAppLogContent: {
      path: "log/getAppLogContent",
      controller: "logController.getAppLogContent"
    },
    openTunnelLogFile: {
      path: "log/openTunnelLogFile",
      controller: "logController.openTunnelLogFile"
    },
    openAppLogFile: {
      path: "log/openAppLogFile",
      controller: "logController.openAppLogFile"
    }
  },
  VERSION: {
    getVersions: {
      path: "version/getVersions",
      controller: "versionController.getVersions"
    },
    downloadVersion: {
      path: "version/downloadVersion",
      controller: "versionController.downloadClientVersionMeta"
    },
    getDownloadedVersions: {
      path: "version/getDownloadedVersions",
      controller: "versionController.getDownloadedVersions"
    },
    deleteDownloadedVersion: {
      path: "version/deleteDownloadedVersion",
      controller: "versionController.deleteDownloadedVersion"
    },
    importLocalClientVersion: {
      path: "version/importLocalClientVersion",
      controller: "versionController.importLocalClientVersion"
    }
  },
  LAUNCH: {
    launch: {
      path: "launch/launch",
      controller: "launchController.launch"
    },
    terminate: {
      path: "launch/terminate",
      controller: "launchController.terminate"
    },
    getStatus: {
      path: "launch/getStatus",
      controller: "launchController.getStatus"
    }
  },
  PROXY: {
    createProxy: {
      path: "proxy/createProxy",
      controller: "proxyController.createProxy"
    },
    modifyProxy: {
      path: "proxy/modifyProxy",
      controller: "proxyController.modifyProxy"
    },
    deleteProxy: {
      path: "proxy/deleteProxy",
      controller: "proxyController.deleteProxy"
    },
    getAllProxies: {
      path: "proxy/getAllProxies",
      controller: "proxyController.getAllProxies"
    },
    modifyProxyStatus: {
      path: "proxy/modifyProxyStatus",
      controller: "proxyController.modifyProxyStatus"
    },
    getLocalPorts: {
      path: "proxy/getLocalPorts",
      controller: "proxyController.getLocalPorts"
    }
  },
  SYSTEM: {
    openUrl: {
      path: "system/openUrl",
      controller: "systemController.openUrl"
    },
    relaunchApp: {
      path: "system/relaunchApp",
      controller: "systemController.relaunchApp"
    },
    openAppData: {
      path: "system/openAppData",
      controller: "systemController.openAppData"
    },
    selectLocalFile: {
      path: "system/selectLocalFile",
      controller: "systemController.selectLocalFile"
    },
    selectLocalDirectory: {
      path: "system/selectLocalDirectory",
      controller: "systemController.selectLocalDirectory"
    },
    getAppGithubLastRelease: {
      path: "system/getAppGithubLastRelease",
      controller: "systemController.getAppGithubLastRelease"
    }
  },
  MCP: {
    getStatus: {
      path: "mcp/getStatus",
      controller: "mcpController.getStatus"
    },
    getConfig: {
      path: "mcp/getConfig",
      controller: "mcpController.getConfig"
    },
    updateConfig: {
      path: "mcp/updateConfig",
      controller: "mcpController.updateConfig"
    },
    start: {
      path: "mcp/start",
      controller: "mcpController.start"
    },
    stop: {
      path: "mcp/stop",
      controller: "mcpController.stop"
    }
  }
};

export const listeners: Listeners = {
  // watchTunnelLog: {
  //   listenerMethod: "logService.watchTunnelLog",
  //   channel: "log:watchTunnelLog"
  // },
  watchTunnelProcess: {
    listenerMethod: "tunnelProcessService.watchTunnelProcess",
    channel: "tunnelProcess:watchTunnelLog"
  },
  tunnelProcessGuardian: {
    listenerMethod: "tunnelProcessService.tunnelProcessGuardian",
    channel: "tunnelProcess:tunnelProcessGuardian"
  },
  watchSystemUsage: {
    listenerMethod: "systemService.getSystemUsage",
    channel: "system:watchSystemUsage"
  }
};
