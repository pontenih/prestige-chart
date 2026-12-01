// Symbol catalog. Each symbol names the source that serves it:
//   okx      OKX perpetual swaps (gold tracks spot, no key)
//   binance  Binance spot (crypto, no key)
//   td       Twelve Data history (free key) + Yahoo live stream (forex, indices, stocks)

export const SYMBOLS = [
  { id: 'XAUUSD', name: 'Gold / U.S. Dollar', group: 'Metal', src: 'okx', okx: 'XAU-USDT-SWAP', fallback: { src: 'binance', bn: 'PAXGUSDT' }, dp: 2 },
  { id: 'XAGUSD', name: 'Silver / U.S. Dollar', group: 'Metal', src: 'okx', okx: 'XAG-USDT-SWAP', dp: 3 },

  { id: 'BTCUSD', name: 'Bitcoin', group: 'Crypto', src: 'binance', bn: 'BTCUSDT', dp: 2 },
  { id: 'ETHUSD', name: 'Ethereum', group: 'Crypto', src: 'binance', bn: 'ETHUSDT', dp: 2 },
  { id: 'SOLUSD', name: 'Solana', group: 'Crypto', src: 'binance', bn: 'SOLUSDT', dp: 2 },
  { id: 'BNBUSD', name: 'BNB', group: 'Crypto', src: 'binance', bn: 'BNBUSDT', dp: 2 },
  { id: 'XRPUSD', name: 'XRP', group: 'Crypto', src: 'binance', bn: 'XRPUSDT', dp: 4 },
  { id: 'DOGEUSD', name: 'Dogecoin', group: 'Crypto', src: 'binance', bn: 'DOGEUSDT', dp: 5 },
  { id: 'ADAUSD', name: 'Cardano', group: 'Crypto', src: 'binance', bn: 'ADAUSDT', dp: 4 },
  { id: 'TONUSD', name: 'Toncoin', group: 'Crypto', src: 'binance', bn: 'TONUSDT', dp: 4 },

  { id: 'EURUSD', name: 'Euro / U.S. Dollar', group: 'Forex', src: 'td', td: 'EUR/USD', yf: 'EURUSD=X', dp: 5 },
  { id: 'GBPUSD', name: 'British Pound / U.S. Dollar', group: 'Forex', src: 'td', td: 'GBP/USD', yf: 'GBPUSD=X', dp: 5 },
  { id: 'USDJPY', name: 'U.S. Dollar / Japanese Yen', group: 'Forex', src: 'td', td: 'USD/JPY', yf: 'JPY=X', dp: 3 },
  { id: 'AUDUSD', name: 'Australian Dollar / U.S. Dollar', group: 'Forex', src: 'td', td: 'AUD/USD', yf: 'AUDUSD=X', dp: 5 },
  { id: 'USDCHF', name: 'U.S. Dollar / Swiss Franc', group: 'Forex', src: 'td', td: 'USD/CHF', yf: 'CHF=X', dp: 5 },
  { id: 'USDCAD', name: 'U.S. Dollar / Canadian Dollar', group: 'Forex', src: 'td', td: 'USD/CAD', yf: 'CAD=X', dp: 5 },
  { id: 'NZDUSD', name: 'New Zealand Dollar / U.S. Dollar', group: 'Forex', src: 'td', td: 'NZD/USD', yf: 'NZDUSD=X', dp: 5 },
  { id: 'EURJPY', name: 'Euro / Japanese Yen', group: 'Forex', src: 'td', td: 'EUR/JPY', yf: 'EURJPY=X', dp: 3 },
  { id: 'GBPJPY', name: 'British Pound / Japanese Yen', group: 'Forex', src: 'td', td: 'GBP/JPY', yf: 'GBPJPY=X', dp: 3 },
  { id: 'USDIDR', name: 'U.S. Dollar / Rupiah', group: 'Forex', src: 'td', td: 'USD/IDR', yf: 'IDR=X', dp: 0 },

  { id: 'NAS100', name: 'Nasdaq 100 Index', group: 'Indeks', src: 'td', td: 'NDX', yf: '^NDX', dp: 2 },
  { id: 'SPX500', name: 'S&P 500 Index', group: 'Indeks', src: 'td', td: 'SPX', yf: '^GSPC', dp: 2 },
  { id: 'US30', name: 'Dow Jones Industrial Average', group: 'Indeks', src: 'td', td: 'DJI', yf: '^DJI', dp: 2 },

  { id: 'NVDA', name: 'NVIDIA', group: 'Saham AS', src: 'td', td: 'NVDA', yf: 'NVDA', dp: 2 },
  { id: 'AAPL', name: 'Apple', group: 'Saham AS', src: 'td', td: 'AAPL', yf: 'AAPL', dp: 2 },
  { id: 'TSLA', name: 'Tesla', group: 'Saham AS', src: 'td', td: 'TSLA', yf: 'TSLA', dp: 2 },
  { id: 'QQQ', name: 'Invesco QQQ (Nasdaq 100 ETF)', group: 'Saham AS', src: 'td', td: 'QQQ', yf: 'QQQ', dp: 2 },
];

export const BY_ID = Object.fromEntries(SYMBOLS.map((s) => [s.id, s]));

export const TIMEFRAMES = [
  { id: '1m', label: '1m', sec: 60 },
  { id: '2m', label: '2m', sec: 120 },
  { id: '3m', label: '3m', sec: 180 },
  { id: '5m', label: '5m', sec: 300 },
  { id: '15m', label: '15m', sec: 900 },
  { id: '30m', label: '30m', sec: 1800 },
  { id: '1h', label: '1H', sec: 3600 },
  { id: '4h', label: '4H', sec: 14400 },
  { id: '1D', label: 'D', sec: 86400 },
  { id: '1W', label: 'W', sec: 604800 },
];
export const TF = Object.fromEntries(TIMEFRAMES.map((t) => [t.id, t]));

export const DEFAULT_WATCHLIST = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'NAS100', 'XAGUSD'];
