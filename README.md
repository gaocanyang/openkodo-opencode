# openkodo-opencode

[OpenKodo](https://openkodo.ai) models in [OpenCode](https://opencode.ai) 2.x, delivered as a plain provider config. There is no plugin to install and nothing runs inside OpenCode.

The provider lives in one file, [`openkodo.jsonc`](openkodo.jsonc). Paste it into your OpenCode config, or let the installer do it for you.

> Unofficial community project. OpenKodo ships its own plugin (`opencode plugin add openkodo`). Use whichever works for you.

## Install

**With the installer** (needs Node.js 20+ and git):

```sh
npx --allow-git=all github:gaocanyang/openkodo-opencode
```

npm 12 and later refuse to fetch a package from a git repository until you allow it for that one command. That is what `--allow-git=all` does. Older npm versions accept the flag as well.

The installer adds `providers.openkodo` to your global OpenCode config. Every other setting, comment and line break in the file stays where it was, and a backup is written next to the file first. Run the command again any time to refresh the model list. Add `-- --uninstall` to remove the block and `-- --dry-run` to preview the change.

**Without npx:**

```sh
git clone https://github.com/gaocanyang/openkodo-opencode
node openkodo-opencode/scripts/install.mjs
```

**By hand:** copy the `openkodo` object from [`openkodo.jsonc`](openkodo.jsonc) into the `providers` object of your global config.

| Platform | Global config |
| --- | --- |
| Windows | `%USERPROFILE%\.config\opencode\opencode.json` or `.jsonc` |
| macOS, Linux | `~/.config/opencode/opencode.json` or `.jsonc` |

Create the file if it does not exist yet. OpenCode applies config changes without a restart.

## Set your API key

Create a key in the OpenKodo console. It starts with `ok_live_`. Then hand it to the OpenCode background service:

```sh
opencode service set env OPENKODO_API_KEY ok_live_...
```

The provider reads `OPENKODO_API_KEY` from the environment of the background service, not from your terminal. A variable set in your shell profile can leave the service without a key until you run `opencode service restart`. The command above stores the key where the service looks for it.

## Use

Type `/models` and pick anything under `openkodo/`. To make one the default, add it to the same config file:

```jsonc
{ "model": "openkodo/deepseek-v4.1-flash-1017" }
```

## Models

<!-- models:start -->

| Model | Context | Max output | $ / 1M in | $ / 1M out | Reasoning effort |
| --- | --- | --- | --- | --- | --- |
| `claude-fable-5-2` | 1,000,000 | 128,000 | 8 | 40 | low, medium, high |
| `claude-sonnet-5-5` | 1,000,000 | 64,000 | 2 | 10 | low, medium, high |
| `muse-ember-1.1` | 1,048,576 | 524,288 | 0.07 | 0.35 | minimal, low, medium, high, xhigh, max |
| `claude-opus-5-5` | 1,000,000 | 64,000 | 4 | 20 | low, medium, high |
| `deepseek-v4.1-flash-1017` | 1,000,000 | 65,536 | 0.3 | 1.2 | none, low, high, max |
| `deepseek-v4.1-flash-1214` | 1,000,000 | 65,536 | 0.3 | 1.2 | none, low, high, max |
| `deepseek-v4.1-flash-economy` | 1,000,000 | 65,536 | 0.3 | 1.2 | none, low, high, max |
| `claude-haiku-5-5` | 1,000,000 | 64,000 | 0.1 | 0.5 | low, medium, high |
| `deepseek-v4-pro-0813` | 1,000,000 | 131,072 | 1.32 | 3.96 | none, low, high, max |
| `gpt-6.2-sol` | 1,052,672 | 128,000 | 2 | 10 | low, medium, high, xhigh, max |
| `gpt-6.3-astra` | 1,052,672 | 128,000 | 8 | 40 | low, medium, high, xhigh, max |
| `gpt-6.2-astra` | 1,052,672 | 128,000 | 8 | 40 | low, medium, high, xhigh, max |
| `glm-5.3` | 1,000,000 | 131,072 | 1.4 | 4.4 | low, medium, high |
| `MiniMax-M4` | 1,000,000 | 131,072 | 0.8 | 3.1 | low, medium, high, max |
| `glm-5.3-flash` | 1,000,000 | 131,072 | 0.15 | 0.5 | low, medium, high |
| `hy4-flash` | 1,000,000 | 131,072 | 0.07 | 0.281 | low, medium, high |
| `hy4` | 1,000,000 | 65,536 | 0.834 | 2.501 | low, medium, high |
| `gpt-6.1-terra` | 1,050,000 | 128,000 | 1 | 5 | low, medium, high, xhigh, max |
| `gpt-6-luna` | 1,050,000 | 128,000 | 0.1 | 0.5 | low, medium, high, xhigh, max |

<!-- models:end -->

Prices are OpenKodo's peak list prices in USD per million tokens, read from the catalog when this table was generated. Some models cost less off-peak and more on long inputs. The [OpenKodo catalog](https://openkodo.ai/models) is the source of truth.

## Update the model list

```sh
npx --allow-git=all github:gaocanyang/openkodo-opencode
```

The installer replaces the block in your config with the current one. To rebuild `openkodo.jsonc` yourself from OpenKodo's public catalog, clone this repo and run `npm run generate`.

## Troubleshooting

**No `openkodo/` models in `/models`.** The background service has no key. Run the `opencode service set env` command again.

**`403 model_not_in_plan`.** Your plan does not include that model. See [OpenKodo plans](https://openkodo.ai/pricing).

**`429 five_hour_credit_limit`.** You used up the 5-hour cap of your plan. It refills on its own.

**`npm error code EALLOWGIT`.** npm 12 or later stopped the download. Add `--allow-git=all` to the command.

**The installer reports invalid JSON or JSONC.** It never writes to a file it cannot parse. Fix the config, or paste the block by hand.

**npx exits with code 128 and prints nothing.** npm lost the connection to GitHub over HTTPS, and the SSH attempt it tries next failed too. `git ls-remote https://github.com/gaocanyang/openkodo-opencode.git` prints the real error. Run the command again once GitHub answers.

**Something else.** The log is at `~/.local/share/opencode/log/opencode.log`. Look for lines with `role=server`.

## How it works

`openkodo.jsonc` is a [custom provider](https://opencode.ai/docs/providers#custom) in OpenCode's own config format:

- `package` and `settings.baseURL` send requests to OpenKodo's OpenAI-compatible endpoint.
- `env` names the variable that holds the key.
- `models` is what `/models` offers. OpenCode does not fetch a model list for a custom provider, so the file carries it. `scripts/gen-models.mjs` builds the entries from OpenKodo's public catalog, with context limits, prices and reasoning effort. Video and image models are left out.

OpenCode validates the file against its public schema every time it loads it. The project pins nothing and bundles nothing, so there is no installed plugin for a new OpenCode release to break. When OpenCode changes its config format, `openkodo.jsonc` changes with it.

## Development

```sh
npm install
npm run generate   # rebuild openkodo.jsonc and the model table from the catalog
npm run validate   # check openkodo.jsonc against OpenCode's schema and scan the repo for keys
npm test           # parser, merge logic, catalog mapping, installer
```

`npm run check` tells you whether the committed files still match the catalog.

## License

[MIT](LICENSE). OpenKodo and OpenCode belong to their respective owners. This project is not affiliated with either.