import Logger from "../core/Logger";
import LogService from "../service/LogService";
import ResponseUtils from "../utils/ResponseUtils";
import BaseController from "./BaseController";

class LogController extends BaseController {
  private readonly _logService: LogService;

  constructor(logService: LogService) {
    super();
    this._logService = logService;
  }

  getTunnelLogContent(req: ControllerParam) {
    this._logService
      .getTunnelLogContent()
      .then(data => {
        req.event.reply(req.channel, ResponseUtils.success(data));
      })
      .catch((err: Error) => {
        Logger.error("LogController.getTunnelLogContent", err);
        req.event.reply(req.channel, ResponseUtils.fail(err));
      });
  }

  getAppLogContent(req: ControllerParam) {
    this._logService
      .getAppLogContent()
      .then(data => {
        req.event.reply(req.channel, ResponseUtils.success(data));
      })
      .catch((err: Error) => {
        Logger.error("LogController.getAppLogContent", err);
        req.event.reply(req.channel, ResponseUtils.fail(err));
      });
  }

  // watchTunnelLogContent(req: ControllerRequest) {
  //   this._logService.watchTunnelLog().then(data => {
  //     req.event.reply(req.reply, this.ResponseUtils.success(data));
  //   });
  // }

  openTunnelLogFile(req: ControllerParam) {
    this._logService
      .openTunnelLogFile()
      .then(data => {
        if (data) {
          ResponseUtils.success();
        } else {
          // ResponseUtils.fail();
        }
      })
      .catch((err: Error) => {
        Logger.error("LogController.openTunnelLogFile", err);
        req.event.reply(req.channel, ResponseUtils.fail(err));
      });
  }

  openAppLogFile(req: ControllerParam) {
    this._logService
      .openAppLogFile()
      .then(data => {
        if (data) {
          ResponseUtils.success();
        } else {
          // ResponseUtils.fail();
        }
      })
      .catch((err: Error) => {
        Logger.error("LogController.openAppLogFile", err);
        req.event.reply(req.channel, ResponseUtils.fail(err));
      });
  }
}

export default LogController;
