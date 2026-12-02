"""Command line:  python -m catallizo AAPL MSFT"""

import sys

from catallizo.analysis import analyze
from catallizo.config import WATCHLIST


def main(tickers: list[str]) -> None:
    for ticker in tickers or list(WATCHLIST):
        result = analyze(ticker)
        signal, ev, bt = result["signal"], result["evaluation"], result["backtest"]
        print(f"\n{result['ticker']}  ${result['price']:,.2f}  ({result['as_of']})")
        print(f"  Signal: {signal['action']}  ({signal['probability_up']:.0%} chance of being higher in "
              f"{signal['horizon_days']} trading days)")
        print(f"  Out-of-sample hit rate {ev['hit_rate']:.1%} vs always-up {ev['always_up_rate']:.1%}  "
              f"(ROC-AUC {ev['roc_auc']:.3f}, {ev['predictions']} days)")
        s, b = bt["strategy_metrics"], bt["buy_hold_metrics"]
        print(f"  Backtest since {bt['dates'][0]}: strategy {s['total_return']:+.0%} "
              f"(max drawdown {s['max_drawdown']:.0%}) vs buy & hold {b['total_return']:+.0%} "
              f"(max drawdown {b['max_drawdown']:.0%})")


if __name__ == "__main__":
    main(sys.argv[1:])
