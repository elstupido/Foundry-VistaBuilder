"""The adapters that ship: our code that speaks to one kind of provider each. REGISTRY is {adapter name: class}."""
from .ai_bridge import AiBridge
from .bridge_paint import BridgePaint

REGISTRY = {a.name: a for a in (AiBridge, BridgePaint)}
