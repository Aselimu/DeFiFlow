"""The loan a plan is tested on, and the price falls it is tested against."""
from decimal import Decimal

from pydantic import Field

from .models import Model

MODEL_VERSION = "loan-stress/2.0"
TARGET_HF = Decimal("1.05")
NO_DEBT = Decimal(99)  # stands for "no debt left" where a number is needed
SHOCKS = (-10, -20, -30)


class Loan(Model):
    """AVAX collateral against a dollar debt, with the liquidation threshold Aave applies to it."""
    collateral_avax: float = Field(gt=0, le=10_000_000)
    debt_usd: float = Field(gt=0, le=1_000_000_000)
    avax_usd: float = Field(gt=0, le=100_000)
    threshold_pct: float = Field(gt=0, le=95)

    @property
    def hf(self) -> Decimal:
        return health(exact(self.collateral_avax), exact(self.debt_usd), exact(self.avax_usd), self.threshold)

    @property
    def threshold(self) -> Decimal:
        return exact(self.threshold_pct) / 100


# Health factor 1.25 under Aave v3's AVAX threshold on Avalanche mainnet. Used when no loan is given, always labelled.
EXAMPLE = Loan(collateral_avax=100, debt_usd=876, avax_usd=15, threshold_pct=73)


def exact(value: float) -> Decimal:
    return Decimal(str(value))


def health(collateral: Decimal, debt: Decimal, price: Decimal, threshold: Decimal) -> Decimal:
    return min(collateral * price * threshold / debt, NO_DEBT) if debt > 0 else NO_DEBT


def label(shock: int) -> str:
    return f"AVAX −{-shock}%"
