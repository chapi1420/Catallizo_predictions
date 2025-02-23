from binance.client import Client
import pandas as pd
import numpy as np
from datetime import datetime

class BinanceDataFetcher:
    def __init__(self, api_key=None, api_secret=None):
        """Initialize Binance Client."""
        self.client = Client(api_key, api_secret)
    
    def get_historical_data(self, symbol="ADAUSDT", interval=Client.KLINE_INTERVAL_1DAY, lookback="365 days ago UTC"):
        """Fetch historical price data from Binance API."""
        klines = self.client.get_historical_klines(symbol, interval, lookback)
        df = pd.DataFrame(klines, columns=[
            "timestamp", "open", "high", "low", "close", "volume", 
            "close_time", "quote_asset_volume", "num_trades", 
            "taker_buy_base", "taker_buy_quote", "ignore"
        ])
        df["timestamp"] = pd.to_datetime(df["timestamp"], unit='ms')
        df = df[["timestamp", "open", "high", "low", "close", "volume"]]
        df[["open", "high", "low", "close", "volume"]] = df[["open", "high", "low", "close", "volume"]].astype(float)
        return df

class TechnicalIndicators:
    @staticmethod
    def add_moving_averages(df, window_sizes=[7, 14]):
        """Calculate Moving Averages."""
        for window in window_sizes:
            df[f"ma_{window}"] = df["close"].rolling(window=window).mean()
        return df

    @staticmethod
    def add_rsi(df, period=14):
        """Calculate RSI."""
        delta = df["close"].diff(1)
        gain = (delta.where(delta > 0, 0)).rolling(window=period).mean()
        loss = (-delta.where(delta < 0, 0)).rolling(window=period).mean()
        rs = gain / loss
        df["rsi"] = 100 - (100 / (1 + rs))
        return df

    @staticmethod
    def add_macd(df, short_window=12, long_window=26, signal_window=9):
        """Calculate MACD."""
        df["ema_12"] = df["close"].ewm(span=short_window, adjust=False).mean()
        df["ema_26"] = df["close"].ewm(span=long_window, adjust=False).mean()
        df["macd"] = df["ema_12"] - df["ema_26"]
        df["macd_signal"] = df["macd"].ewm(span=signal_window, adjust=False).mean()
        df.drop(columns=["ema_12", "ema_26"], inplace=True)  # Drop unnecessary columns
        return df

class CryptoDataPipeline:
    def __init__(self, api_key=None, api_secret=None):
        """Initialize data pipeline."""
        self.fetcher = BinanceDataFetcher(api_key, api_secret)

    def get_processed_data(self, symbol="ADAUSDT", interval=Client.KLINE_INTERVAL_1DAY, lookback="365 days ago UTC"):
        """Fetch, process, and return cleaned crypto data."""
        df = self.fetcher.get_historical_data(symbol, interval, lookback)
        df = TechnicalIndicators.add_moving_averages(df)
        df = TechnicalIndicators.add_rsi(df)
        df = TechnicalIndicators.add_macd(df)
        return df
    
    def save_to_csv(self, df, symbol="ADAUSDT"):
        """Save processed data to CSV with timestamp in filename."""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        filename = f"{symbol}_data_{timestamp}.csv"
        df.to_csv(filename, index=False)
        print(f"Data saved to {filename}")

if __name__ == "__main__":
    pipeline = CryptoDataPipeline()
    ada_data = pipeline.get_processed_data()
    pipeline.save_to_csv(ada_data)
    print(ada_data.tail())
