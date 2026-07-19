import BeanFactory from "../core/BeanFactory";
import { BusinessError, ResponseCode } from "../core/BusinessError";
import Logger from "../core/Logger";
import McpService from "../service/McpService";
import ResponseUtils from "../utils/ResponseUtils";

class McpController {
  private _mcpService: McpService;

  constructor() {
    this._mcpService = BeanFactory.getBean("mcpService");
  }

  async getStatus(req: ControllerParam) {
    try {
      const status = this._mcpService.getStatus();
      req.event.reply(req.channel, ResponseUtils.success(status));
    } catch (err) {
      Logger.error("McpController.getStatus", err as Error);
      req.event.reply(req.channel, ResponseUtils.fail(err as Error));
    }
  }

  async getConfig(req: ControllerParam) {
    try {
      const config = this._mcpService.getConfig();
      req.event.reply(req.channel, ResponseUtils.success(config));
    } catch (err) {
      Logger.error("McpController.getConfig", err as Error);
      req.event.reply(req.channel, ResponseUtils.fail(err as Error));
    }
  }

  async updateConfig(req: ControllerParam) {
    try {
      // 兼容 args 直接是配置对象 / 被包一层的情况
      const raw = req.args;
      const config =
        raw && typeof raw === "object" && !Array.isArray(raw)
          ? { ...(raw as Record<string, unknown>) }
          : {};
      this._mcpService.updateConfig(config as any);
      req.event.reply(
        req.channel,
        ResponseUtils.success(this._mcpService.getConfig())
      );
    } catch (err) {
      Logger.error("McpController.updateConfig", err as Error);
      const error = err as Error;
      if (error?.message) {
        req.event.reply(req.channel, {
          bizCode: "B1000",
          data: null,
          message: error.message
        });
      } else {
        req.event.reply(req.channel, ResponseUtils.fail(error));
      }
    }
  }

  async start(req: ControllerParam) {
    try {
      await this._mcpService.start();
      req.event.reply(
        req.channel,
        ResponseUtils.success(this._mcpService.getStatus())
      );
    } catch (error) {
      Logger.error("McpController.start", error as Error);
      // Prefer original message when available
      const err = error as Error;
      if (err?.message) {
        req.event.reply(req.channel, {
          bizCode: "B1000",
          data: null,
          message: err.message
        });
      } else {
        req.event.reply(
          req.channel,
          ResponseUtils.fail(new BusinessError(ResponseCode.INTERNAL_ERROR))
        );
      }
    }
  }

  async stop(req: ControllerParam) {
    try {
      await this._mcpService.stop();
      req.event.reply(
        req.channel,
        ResponseUtils.success(this._mcpService.getStatus())
      );
    } catch (err) {
      Logger.error("McpController.stop", err as Error);
      req.event.reply(req.channel, ResponseUtils.fail(err as Error));
    }
  }
}

export default McpController;
