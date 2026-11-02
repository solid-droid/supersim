import { definePlugin, type ProjectFs } from "@sq/sim-core";
import type { UiRegistry } from "@sq/sim-ui";
import { Rocket } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type BetaEntry, createPublisher } from "./channels.ts";
import { createGameKeys } from "./crypto.ts";
import type { MetaMain } from "./meta.ts";
import { makePackage } from "./pkg.ts";

/** The game's identity, kept with the project (the public half only). */
const GAME_FILE = "publish/game.json";
interface GameFile {
  readonly game: string;
  readonly gameKey: string;
}

/** Everything in the project except the publishing records themselves. */
async function projectFiles(fs: ProjectFs): Promise<Record<string, string>> {
  const listed = await fs.list("");
  const files: Record<string, string> = {};
  if (!listed.ok) return files;
  for (const path of listed.value) {
    if (path.startsWith("publish/")) continue;
    const text = await fs.read(path);
    if (text.ok) files[path] = text.value;
  }
  return files;
}

export const publishModule = definePlugin({
  setup(ctx) {
    const ui = ctx.use<UiRegistry>("ui");
    const { fs, storage } = ctx.platform;
    // The private key never leaves this device (later: the hub keeps it encrypted, plan §5.4).
    const keyName = (gameKey: string) => `publish.key.${gameKey}`;
    const remove = ui?.addOption({
      id: "publish.releases",
      workspace: "library",
      pinned: true,
      label: "Publish",
      icon: Rocket,
      order: 49,
      body: () => (
        <Releases
          fs={fs}
          privateKey={(gameKey) => storage.get(keyName(gameKey))}
          makeGame={async (game) => {
            const keys = await createGameKeys();
            storage.set(keyName(keys.publicKey), keys.privateKey);
            const file: GameFile = { game, gameKey: keys.publicKey };
            await fs.write(GAME_FILE, `${JSON.stringify(file, null, 2)}\n`);
          }}
        />
      ),
    });
    return () => remove?.();
  },
});

function Releases({
  fs,
  privateKey,
  makeGame,
}: {
  fs: ProjectFs;
  privateKey(gameKey: string): string | undefined;
  makeGame(game: string): Promise<void>;
}) {
  const [game, setGame] = useState<GameFile>();
  const [live, setLive] = useState<MetaMain>();
  const [beta, setBeta] = useState<BetaEntry[]>([]);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const publisher = game && createPublisher({ fs, game: game.game, gameKey: game.gameKey });
  const load = useCallback(async () => {
    const text = await fs.read(GAME_FILE);
    const found = text.ok ? (JSON.parse(text.value) as GameFile) : undefined;
    setGame(found);
    if (!found) return;
    const p = createPublisher({ fs, game: found.game, gameKey: found.gameKey });
    setLive(await p.live());
    setBeta(await p.beta());
  }, [fs]);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (job: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    const result = await job();
    setNote(result.ok ? done : (result.error ?? "that didn't work"));
    await load();
  };

  if (!game)
    return (
      <>
        <div className="files__note">
          A published game has its own key: it signs every release, so players and servers know it's really
          this game. Make one to start publishing (a fork of a game gets a new key).
        </div>
        <div className="files__row">
          <input type="text" placeholder="game name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" disabled={!name} onClick={() => void makeGame(name).then(load)}>
            make game key
          </button>
        </div>
      </>
    );

  const key = privateKey(game.gameKey);
  const god = { name: "you", role: key ? "god" : "gm", privateKey: key ?? "" };
  return (
    <>
      <div className="sim-panel__sub">{game.game}</div>
      <div className="files__note">
        Live: {live ? `version ${live.version} (${live.assets.length} files)` : "nothing yet"}
        {key ? "" : " · this device doesn't hold the game key, so it can't approve releases"}
      </div>
      <div className="sim-history__actions">
        <button
          type="button"
          onClick={() =>
            void act(async () => {
              const files = await projectFiles(fs);
              const version = `0.${beta.length + 1}.0`;
              const pkg = await makePackage(
                { id: game.game, version, author: "you", note: "", plugins: {} },
                files,
              );
              return publisher ? publisher.publishBeta(pkg) : { ok: false, error: "no game" };
            }, "Sent to beta: approve it to make it live.")
          }
        >
          publish to beta
        </button>
        <button
          type="button"
          disabled={!live?.parent}
          onClick={() =>
            void act(async () => (publisher ? publisher.rollback() : { ok: false }), "Rolled back.")
          }
        >
          roll back live
        </button>
      </div>
      {beta.map((entry) => (
        <div key={`${entry.pkg.manifest.id}@${entry.pkg.manifest.version}`} className="sim-list__item">
          <span>
            {entry.pkg.manifest.version} · {entry.pkg.manifest.files.length} files
          </span>
          <small>{entry.state}</small>
          {entry.state === "waiting" && publisher && (
            <>
              <button
                type="button"
                onClick={() => void act(() => publisher.approve(entry.pkg, god), "It's live.")}
              >
                approve
              </button>
              <button
                type="button"
                onClick={() => void act(() => publisher.reject(entry.pkg, "not now"), "Rejected.")}
              >
                reject
              </button>
            </>
          )}
        </div>
      ))}
      {note && <div className="files__note">{note}</div>}
    </>
  );
}
