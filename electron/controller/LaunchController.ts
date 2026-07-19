import Logger from "../core/Logger";
import TunnelProcessService from "../service/TunnelProcessService";
import ResponseUtils from "../utils/ResponseUtils";
import BaseController from "./BaseController";

class LaunchController extends BaseController {
  private readonly _tunnelProcessService: TunnelProcessService;

  constructor(tunnelProcessService: TunnelProcessService) {
    super();
    this._tunnelProcessService = tunnelProcessService;
  }

  launch(req: ControllerParam) {
    this._tunnelProcessService
      .startTunnelProcess()
      .then(r => {
        req.event.reply(req.channel, ResponseUtils.success());
      })
      .catch((err: Error) => {
        Logger.error("LaunchController.launch", err);
        req.event.reply(req.channel, ResponseUtils.fail(err));
      });
  }

  terminate(req: ControllerParam) {
    this._tunnelProcessService
      .stopTunnelProcess()
      .then(r => {
        req.event.reply(req.channel, ResponseUtils.success());
      })
      .catch(err => {
        Logger.error("LaunchController.terminate", err);
        req.event.reply(req.channel, ResponseUtils.fail(err));
      });
  }

  getStatus(req: ControllerParam) {
    const running = this._tunnelProcessService.isRunning();
    const connectionError = running
      ? this._tunnelProcessService.readTunnelConnectionError()
      : null;
    req.event.reply(
      req.channel,
      ResponseUtils.success({
        running,
        lastStartTime: this._tunnelProcessService.tunnelLastStartTime,
        connectionError
      })
    );
  }
}

export default LaunchController;
