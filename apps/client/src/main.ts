import "./styles.css";
import { GameClient } from "./net";
import { LobbyUI } from "./ui";

const backgroundRoot = document.querySelector<HTMLElement>("#bg");
const uiRoot = document.querySelector<HTMLElement>("#ui");

if (!backgroundRoot || !uiRoot) {
  throw new Error("Missing #bg or #ui application root.");
}

const client = new GameClient();
new LobbyUI(uiRoot, client);

void import("./background")
  .then(({ startBackground }) => {
    startBackground(backgroundRoot);
  })
  .catch((error: unknown) => {
    console.warn("Animated background unavailable.", error);
  });
