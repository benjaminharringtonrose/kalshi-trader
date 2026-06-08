import {
  Configuration,
  HistoricalApi,
  MarketApi,
  OrdersApi,
  PortfolioApi,
} from "kalshi-typescript";
import { config } from "../config";
import { createLogger } from "../utils/logger";

const log = createLogger("client");

function buildConfiguration(): Configuration {
  const opts: ConstructorParameters<typeof Configuration>[0] = {
    apiKey: config.kalshi.apiKey,
    basePath: config.kalshi.baseUrl,
  };

  if (config.kalshi.privateKeyPem) {
    opts.privateKeyPem = config.kalshi.privateKeyPem;
  }

  return new Configuration(opts);
}

let _sdkConfig: Configuration | null = null;
let _marketApi: MarketApi | null = null;
let _historicalApi: HistoricalApi | null = null;
let _ordersApi: OrdersApi | null = null;
let _portfolioApi: PortfolioApi | null = null;

function getSdkConfig(): Configuration {
  if (!_sdkConfig) {
    _sdkConfig = buildConfiguration();
    log.info("Kalshi SDK clients initialized", {
      baseUrl: config.kalshi.baseUrl,
    });
  }
  return _sdkConfig;
}

export function getMarketApi(): MarketApi {
  if (!_marketApi) _marketApi = new MarketApi(getSdkConfig());
  return _marketApi;
}

export function getHistoricalApi(): HistoricalApi {
  if (!_historicalApi) _historicalApi = new HistoricalApi(getSdkConfig());
  return _historicalApi;
}

export function getOrdersApi(): OrdersApi {
  if (!_ordersApi) _ordersApi = new OrdersApi(getSdkConfig());
  return _ordersApi;
}

export function getPortfolioApi(): PortfolioApi {
  if (!_portfolioApi) _portfolioApi = new PortfolioApi(getSdkConfig());
  return _portfolioApi;
}
