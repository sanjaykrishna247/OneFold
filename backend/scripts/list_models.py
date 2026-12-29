"""Lists the models your NVIDIA key can call right now (`make models`), and checks the ones in .env."""
import httpx

from app.config import settings

KINDS = {"embed": "Embeddings (EMBED_MODEL)", "rerank": "Reranking (not used)", "flux": "Images", "stable-diffusion": "Images"}


def kind(model_id: str) -> str:
    return next((label for key, label in KINDS.items() if key in model_id), "Chat (LLM_MODEL, LLM_MODEL_FAST)")


def main() -> None:
    if not settings.NVIDIA_API_KEY.startswith("nvapi-"):
        print("Paste your key into .env first (NVIDIA_API_KEY=nvapi-...).")
        return
    resp = httpx.get(f"{settings.LLM_BASE_URL}/models", headers={"Authorization": f"Bearer {settings.NVIDIA_API_KEY}"}, timeout=30)
    resp.raise_for_status()
    ids = sorted(m["id"] for m in resp.json()["data"])
    groups: dict[str, list[str]] = {}
    for model_id in ids:
        groups.setdefault(kind(model_id), []).append(model_id)
    for label, models in groups.items():
        print(f"\n{label}:")
        for model_id in models:
            print(f"  {model_id}")
    print("\nYour .env:")
    for name in ("LLM_MODEL", "LLM_MODEL_FAST", "EMBED_MODEL"):
        value = getattr(settings, name)
        print(f"  {'✓' if value in ids else '✗ not available'}  {name}={value}")
    print("  Images are not listed here. FLUX is checked the first time you press Generate 3 logos.")


if __name__ == "__main__":
    main()
