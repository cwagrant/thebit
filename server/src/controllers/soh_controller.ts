import Controller from "./controller.js";
import net from "node:net";

const DEFAULT_PORT = 43384;

const TUNICS: { [key: string]: string } = {
  kokiri: "Link.KokiriTunic",
  goron: "Link.GoronTunic",
  zora: "Link.ZoraTunic"
};

const ALL_TUNICS = "all";

// Ship of Harkinian's "Sail" network feature is a TCP *client*: the game connects
// out to a server (this controller) and exchanges NUL-terminated JSON packets.
// We send it console commands, which it runs as if typed into its console.
export default class SohController extends Controller {
  server: net.Server;
  socket: net.Socket | undefined;
  port: number;
  host: string | undefined;
  listening: boolean = false;
  lastError: string | undefined;
  nextId: number = 1;
  received: string = "";

  constructor(config: IController) {
    super(config);

    const { port, host } = config.options || {};
    const parsedPort = parseInt(port);

    this.port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : DEFAULT_PORT;
    this.host = typeof host === "string" && host.trim() !== "" ? host.trim() : undefined;
    this.server = net.createServer((socket) => this.attach(socket));

    this.server.on("error", (err: any) => {
      this.listening = false;
      this.lastError = `Couldn't listen on port ${this.port}: ${err?.message || err}`;
      console.error("SoH Error:", this.lastError);
    });

    this.server.listen(this.port, this.host, () => {
      this.listening = true;
      this.lastError = undefined;
      console.log(`SoH: waiting for Ship of Harkinian to connect on ${this.host || "*"}:${this.port}`);
    });
  }

  static get kind(): string {
    return "soh";
  }

  static get fields(): SettingField[] {
    return [
      {
        key: "port",
        label: "Port",
        type: "text",
        placeholder: String(DEFAULT_PORT),
        help: `The port thebit listens on for Ship of Harkinian (default ${DEFAULT_PORT}). In SoH, open Network > Sail, set Host to this machine's address and Port to this, then click Enable.`
      },
      {
        key: "host",
        label: "Listen address",
        type: "text",
        placeholder: "0.0.0.0",
        help: "Optional. The network interface to listen on; leave blank to accept connections on all of them, or use 127.0.0.1 if SoH runs on this machine."
      }
    ];
  }

  get status(): ControllerStatus {
    if (this.socket)
      return { state: "connected" };

    if (this.lastError)
      return { state: "disconnected", error: this.lastError };

    // Listening, waiting for the game to connect to us.
    return { state: "connecting" };
  }

  private attach(socket: net.Socket): void {
    if (this.socket) {
      console.log("SoH: a new game connected, dropping the previous connection.");
      this.socket.destroy();
    }

    this.socket = socket;
    this.received = "";
    console.log(`SoH: connected from ${socket.remoteAddress}:${socket.remotePort}`);

    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => this.receive(chunk));
    socket.on("error", (err) => console.error("SoH socket error:", err.message));
    socket.on("close", () => {
      if (this.socket === socket) {
        this.socket = undefined;
        console.log("SoH: disconnected");
      }
    });
  }

  private receive(chunk: string): void {
    this.received += chunk;

    let end: number;

    while ((end = this.received.indexOf("\0")) !== -1) {
      const packet = this.received.slice(0, end);
      this.received = this.received.slice(end + 1);

      if (packet.trim() === "")
        continue;

      try {
        this.handlePacket(JSON.parse(packet));
      } catch (err: any) {
        console.error("SoH: couldn't parse packet", packet, err?.message || err);
      }
    }
  }

  private handlePacket(payload: any): void {
    if (payload?.type === "result" && payload.status !== "success")
      console.error(`SoH: request ${payload.id} returned '${payload.status}'.`);

    // Hooks (OnSceneFlagSet etc.) are sent unprompted; nothing uses them yet.
  }

  sendCommand(command: string): boolean {
    if (!this.socket) {
      console.error(`SoH: not connected, dropping command '${command}'.`);
      return false;
    }

    const packet = { id: this.nextId++, type: "command", command };

    console.debug("SoH: sending", packet);
    this.socket.write(JSON.stringify(packet) + "\0");

    return true;
  }

  // Accepts "#RGB", "#RRGGBB" or "#RRGGBBAA" (the "#" is optional) and returns
  // the "#RRGGBBAA" form SoH's console parses as a color.
  static normalizeColor(value: unknown): string | undefined {
    if (typeof value !== "string")
      return undefined;

    let hex = value.trim().replace(/^#/, "");

    if (/^[0-9a-f]{3}$/i.test(hex))
      hex = hex.split("").map((c) => c + c).join("");

    if (/^[0-9a-f]{6}$/i.test(hex))
      hex += "FF";

    return /^[0-9a-f]{8}$/i.test(hex) ? `#${hex.toUpperCase()}` : undefined;
  }

  private tunicsFor(key: string | undefined): string[] {
    const name = (key || "").toLowerCase();

    if (name === ALL_TUNICS)
      return Object.values(TUNICS);

    const cvar = TUNICS[name];

    return cvar ? [cvar] : [];
  }

  setColor(tunics: string[], color: string): void {
    for (const tunic of tunics) {
      this.sendCommand(`set gCosmetics.${tunic}.Value ${color}`);
      this.sendCommand(`set gCosmetics.${tunic}.Changed 1`);
    }
  }

  resetColor(tunics: string[]): void {
    for (const tunic of tunics)
      this.sendCommand(`set gCosmetics.${tunic}.Changed 0`);
  }

  start(): boolean {
    this.active = true;

    return this.active;
  }

  stop(): boolean {
    this.active = false;

    return this.active;
  }

  reset(): boolean {
    return false;
  }

  dispose(): void {
    this.socket?.destroy();
    this.socket = undefined;
    this.server.close();
  }

  getActions(): Actions {
    const tunicActions = (): Action[] => [
      { action: "setColor", props: { color: "color" } },
      { action: "resetColor", props: {} }
    ];

    return {
      tunics: Object.fromEntries(
        [...Object.keys(TUNICS), ALL_TUNICS].map((key) => [key, tunicActions()])
      )
    };
  }

  // path is "tunics.<kokiri|goron|zora|all>", e.g. from a listener rule:
  //   { controller: "SoH", action: "setColor", path: "tunics.all", color: "#ff00ff" }
  action(action: string, path: string | string[], props: any): void {
    const segments = Array.isArray(path) ? [...path] : String(path || "").split(".");
    const [group, target] = segments;

    if (group !== "tunics") {
      console.error(`SoH: unknown path '${segments.join(".")}'.`);
      return;
    }

    const tunics = this.tunicsFor(target);

    if (tunics.length === 0) {
      console.error(`SoH: unknown tunic '${target}'. Use one of ${[...Object.keys(TUNICS), ALL_TUNICS].join(", ")}.`);
      return;
    }

    if (action === "setColor") {
      const color = SohController.normalizeColor(props?.color);

      if (!color) {
        console.error(`SoH: '${props?.color}' isn't a hex color like #1E691B.`);
        return;
      }

      this.setColor(tunics, color);
    } else if (action === "resetColor") {
      this.resetColor(tunics);
    } else {
      console.error(`SoH: unknown action '${action}'.`);
    }
  }
}
