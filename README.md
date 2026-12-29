# OneFold (StartupOS)

An AI company of department agents that guides first-time Indian founders from an idea to a registered, compliant, marketed startup. Prototype Lab project, B.E. CSE, SKCET.

- **Build plan and rules:** `CLAUDE.md`
- **Agent prompts:** `AGENT_PROMPTS.md`
- **Phases:** `BUILD_PROMPTS.md`
- **Feature notes:** `docs/`

## Run it on a Mac

```
scripts/setup_mac.sh   # installs and checks everything
make migrate
make dev               # backend on :8000, frontend on :5173
make test
```

Paste your NVIDIA key into `.env` (free at build.nvidia.com). Without a key, the agents use their built-in templates.

## Credits and licences

The Boardroom's 3D office (`frontend/src/components/boardroom/office/`) is original work. The people, furniture, room and props are built from simple shapes in code. No 3D models, textures or images were downloaded, so no third-party art licences apply. The libraries it uses:

| Library | Use | Licence |
|---|---|---|
| [three](https://github.com/mrdoob/three.js) 0.169 | 3D rendering | MIT |
| [@react-three/fiber](https://github.com/pmndrs/react-three-fiber) 8 | React renderer for three | MIT |
| [@react-three/drei](https://github.com/pmndrs/drei) 9 | Camera controls, HTML labels in the scene | MIT |

Fonts: Familjen Grotesk and Source Serif 4, both under the SIL Open Font License, via Fontsource.
