import os


def paid_plans_enabled() -> bool:
    return os.getenv("CLICKO_PAID_PLANS_ENABLED") == "true"


def initial_plan() -> str:
    return "Growth" if paid_plans_enabled() else "free"
