// Um "tocador" por canal. Arquivos e links usam <audio>; YouTube usa o player dele.
import { youtubeId } from "./youtube";

export interface Voice {
  configure(loop: boolean, volume: number): void;
  /** `at` calcula o ponto certo quando a duração for conhecida. */
  seek(at: (duration: number) => number): void;
  play(): void;
  pause(): void;
  destroy(): void;
}

export interface Events {
  ended(): void;
  /** O som começou a sair de fato. */
  started(): void;
  blocked(value: boolean): void;
  failed(): void;
}

function audioVoice(src: string, events: Events): Voice {
  const audio = new Audio(src);
  let destroyed = false;
  audio.addEventListener("ended", () => events.ended());
  audio.addEventListener("playing", () => events.started());
  audio.addEventListener("error", () => !destroyed && events.failed());
  return {
    configure(loop, volume) {
      audio.loop = loop;
      audio.volume = volume;
    },
    seek(at) {
      const apply = () => {
        const target = at(audio.duration);
        if (Math.abs(audio.currentTime - target) > 0.3) audio.currentTime = target;
      };
      if (audio.readyState >= 1) apply();
      else audio.addEventListener("loadedmetadata", apply, { once: true });
    },
    play() {
      if (!audio.paused || (!audio.loop && audio.ended)) return;
      audio.play().then(
        () => events.blocked(false),
        (error: DOMException) => error.name === "NotAllowedError" && events.blocked(true),
      );
    },
    pause: () => audio.pause(),
    destroy() {
      destroyed = true;
      audio.pause();
      audio.removeAttribute("src");
    },
  };
}

interface Player {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getDuration(): number;
  getCurrentTime(): number;
  getPlayerState(): number;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: { Player: new (element: HTMLElement, options: object) => Player };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const ENDED = 0;
const PLAYING = 1;
const BUFFERING = 3;

let api: Promise<void> | null = null;
function loadApi(): Promise<void> {
  return (api ??= new Promise<void>((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve();
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => ((api = null), script.remove(), reject(new Error("YouTube indisponível")));
    document.head.append(script);
  }));
}

function youtubeVoice(video: string, events: Events): Voice {
  const holder = document.body.appendChild(document.createElement("div"));
  const mount = holder.appendChild(document.createElement("div"));
  let player: Player | null = null;
  let destroyed = false;
  let wanted = false;
  let loop = false;
  let volume = 1;
  let target: ((duration: number) => number) | null = null;
  let check: ReturnType<typeof setTimeout> | undefined;

  function apply() {
    if (!player) return;
    player.setVolume(Math.round(volume * 100));
    if (target) {
      const at = target(player.getDuration() || NaN);
      if (Math.abs(player.getCurrentTime() - at) > 1) player.seekTo(at, true);
      target = null;
    }
    const state = player.getPlayerState();
    if (!wanted) return player.pauseVideo();
    if (state === PLAYING || state === BUFFERING || (state === ENDED && !loop)) return;
    player.playVideo();
    // Se depois de um tempo não começou, o navegador provavelmente bloqueou.
    clearTimeout(check);
    check = setTimeout(() => {
      const now = player?.getPlayerState();
      if (!destroyed && wanted && now !== PLAYING && now !== BUFFERING && now !== ENDED) events.blocked(true);
    }, 5000);
  }

  loadApi().then(
    () => {
      if (destroyed) return;
      const created = new window.YT!.Player(mount, {
        width: 200,
        height: 200,
        videoId: video,
        playerVars: { controls: 0, playsinline: 1 },
        events: {
          onReady: () => {
            player = created;
            apply();
          },
          onStateChange: ({ data }: { data: number }) => {
            if (data === PLAYING) (events.blocked(false), events.started());
            if (data !== ENDED || destroyed) return;
            if (loop) (created.seekTo(0, true), created.playVideo());
            else events.ended();
          },
          onAutoplayBlocked: () => events.blocked(true),
          onError: () => !destroyed && events.failed(),
        },
      });
    },
    () => !destroyed && events.failed(),
  );

  return {
    configure(nextLoop, nextVolume) {
      loop = nextLoop;
      volume = nextVolume;
      player?.setVolume(Math.round(volume * 100));
    },
    seek(at) {
      target = at;
      apply();
    },
    play() {
      wanted = true;
      apply();
    },
    pause() {
      wanted = false;
      player?.pauseVideo();
    },
    destroy() {
      destroyed = true;
      clearTimeout(check);
      player?.destroy();
      holder.remove();
    },
  };
}

export function createVoice(src: string, events: Events): Voice {
  const video = youtubeId(src);
  return video ? youtubeVoice(video, events) : audioVoice(src, events);
}
