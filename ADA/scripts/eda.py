import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

class CryptoEDA:
    def __init__(self, file_path):
        """Load the dataset."""
        self.df = pd.read_csv(file_path)
        self.df['timestamp'] = pd.to_datetime(self.df['timestamp'])
    
    def describe_data(self):
        """Print basic statistics of the dataset."""
        print(self.df.describe())
    
    def plot_closing_price(self):
        """Plot the closing price over time."""
        plt.figure(figsize=(20,6))
        plt.plot(self.df['timestamp'], self.df['close'], label='Closing Price', color='blue')
        plt.xlabel("Date")
        plt.ylabel("Price (USD)")
        plt.title("Closing Price Over Time")
        plt.legend()
        plt.show()
    
    def plot_moving_averages(self):
        """Plot moving averages."""
        plt.figure(figsize=(24,6))
        plt.plot(self.df['timestamp'], self.df['close'], label='Closing Price', color='blue')
        for ma in [7, 14]:
            if f'ma_{ma}' in self.df.columns:
                plt.plot(self.df['timestamp'], self.df[f'ma_{ma}'], label=f'MA {ma}')
        plt.xlabel("Date")
        plt.ylabel("Price (USD)")
        plt.title("Moving Averages")
        plt.legend()
        plt.show()
    
    def plot_rsi(self):
        """Plot the RSI indicator."""
        plt.figure(figsize=(24,4))
        plt.plot(self.df['timestamp'], self.df['rsi'], label='RSI', color='purple')
        plt.axhline(70, linestyle='--', color='red', alpha=0.5)
        plt.axhline(30, linestyle='--', color='green', alpha=0.5)
        plt.xlabel("Date")
        plt.ylabel("RSI Value")
        plt.title("Relative Strength Index (RSI)")
        plt.legend()
        plt.show()
    
    def plot_macd(self):
        """Plot MACD and signal line."""
        plt.figure(figsize=(24,4))
        plt.plot(self.df['timestamp'], self.df['macd'], label='MACD', color='black')
        plt.plot(self.df['timestamp'], self.df['macd_signal'], label='Signal Line', color='red')
        plt.xlabel("Date")
        plt.ylabel("MACD Value")
        plt.title("MACD & Signal Line")
        plt.legend()
        plt.show()
    
if __name__ == "__main__":
    file_path = "/home/nahomnadew/Desktop/AI/models/crypto/models/ADA/data/ADAUSDT_data_1hr_20250222_165715.csv"  
    eda = CryptoEDA(file_path)
    eda.describe_data()
    eda.plot_closing_price()
    eda.plot_moving_averages()
    eda.plot_rsi()
    eda.plot_macd()
