"""Simple demo window: drop (or choose) a recorded video, get the overlaid video back.

  python gui.py                         # open the window
  python gui.py data/videos/p1_mixed.mp4  # open it and start on this video

The output goes to outputs/<video name>_overlay.mp4 (H.264 where available) with the
skeleton, knee angle, rep count, cues, arrows and a summary screen at the end, plus the
per-rep CSV log. Dragging files onto the window needs the optional package tkinterdnd2;
without it, click the box to choose files. The live camera app is still main.py.
"""
import os
import platform
import queue
import subprocess
import sys
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

from rehab.config import ROOT
from rehab.video_render import Cancelled, default_output, render_video

try:                                     # optional: real drag-and-drop
    from tkinterdnd2 import DND_FILES, TkinterDnD
except ImportError:
    TkinterDnD = None

VIDEO_TYPES = [("Videos", "*.mp4 *.mov *.MOV *.avi *.mkv *.m4v"), ("All files", "*.*")]
VIDEO_EXT = {".mp4", ".mov", ".avi", ".mkv", ".m4v"}
BG, FG, ACCENT, MUTED = "#1e2430", "#ffffff", "#3ddc84", "#a0a8b8"


def open_path(path: Path) -> None:
    """Open a file or folder with the system's default app."""
    if platform.system() == "Windows":
        os.startfile(path)                               # noqa: S606 (local file)
    elif platform.system() == "Darwin":
        subprocess.run(["open", str(path)], check=False)
    else:
        subprocess.run(["xdg-open", str(path)], check=False)


def dropped_paths(tk_root: tk.Misc, data: str) -> list[Path]:
    """tkinterdnd2 gives a Tcl list: paths with spaces come wrapped in {braces}."""
    return [Path(p) for p in tk_root.tk.splitlist(data)]


class App:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.jobs: queue.Queue[Path] = queue.Queue()
        self.events: queue.Queue[tuple] = queue.Queue()
        self.worker: threading.Thread | None = None
        self.cancel_flag = threading.Event()
        self.out_dir = ROOT / "outputs"
        self.last_output: Path | None = None

        root.title("Sit-to-Stand Video Demo")
        root.configure(bg=BG)
        root.geometry("640x520")
        root.minsize(520, 460)

        style = ttk.Style(root)
        style.theme_use("clam")
        style.configure("TRadiobutton", background=BG, foreground=FG, font=("Segoe UI", 11))
        style.configure("TButton", font=("Segoe UI", 11), padding=6)
        style.configure("green.Horizontal.TProgressbar", troughcolor="#2c3444", background=ACCENT)

        tk.Label(root, text="Sit-to-Stand Video Demo", bg=BG, fg=FG,
                 font=("Segoe UI", 18, "bold")).pack(pady=(16, 4))
        tk.Label(root, text="Side-view video in, overlaid video out", bg=BG, fg=MUTED,
                 font=("Segoe UI", 11)).pack()

        hint = "Drop video files here\nor click to choose" if TkinterDnD else "Click to choose video files"
        self.drop = tk.Label(root, text=hint, bg="#2c3444", fg=FG, font=("Segoe UI", 15),
                             relief="ridge", bd=3, height=6, cursor="hand2")
        self.drop.pack(fill="x", padx=24, pady=14)
        self.drop.bind("<Button-1>", lambda e: self.choose())
        if TkinterDnD:
            self.drop.drop_target_register(DND_FILES)
            self.drop.dnd_bind("<<Drop>>", self.on_drop)

        opts = tk.Frame(root, bg=BG)
        opts.pack(fill="x", padx=24)
        self.mode = tk.StringVar(value="train")
        self.model = tk.StringVar(value="full")
        tk.Label(opts, text="Mode:", bg=BG, fg=MUTED, font=("Segoe UI", 11)).grid(row=0, column=0, sticky="w")
        ttk.Radiobutton(opts, text="Training", value="train", variable=self.mode).grid(row=0, column=1, padx=6)
        ttk.Radiobutton(opts, text="30-second test", value="test", variable=self.mode).grid(row=0, column=2, padx=6)
        tk.Label(opts, text="Model:", bg=BG, fg=MUTED, font=("Segoe UI", 11)).grid(row=1, column=0, sticky="w")
        ttk.Radiobutton(opts, text="Full (accurate)", value="full", variable=self.model).grid(row=1, column=1, padx=6)
        ttk.Radiobutton(opts, text="Lite (fast)", value="lite", variable=self.model).grid(row=1, column=2, padx=6)

        self.bar = ttk.Progressbar(root, style="green.Horizontal.TProgressbar", maximum=1.0)
        self.bar.pack(fill="x", padx=24, pady=(16, 4))
        self.status = tk.Label(root, text=f"Output folder: {self.out_dir}", bg=BG, fg=MUTED,
                               font=("Segoe UI", 10), wraplength=590, justify="left")
        self.status.pack(fill="x", padx=24)
        self.result = tk.Label(root, text="", bg=BG, fg=ACCENT, font=("Segoe UI", 12, "bold"),
                               wraplength=590, justify="left")
        self.result.pack(fill="x", padx=24, pady=6)

        btns = tk.Frame(root, bg=BG)
        btns.pack(pady=6)
        self.play_btn = ttk.Button(btns, text="Play result", command=self.play, state="disabled")
        self.play_btn.grid(row=0, column=0, padx=4)
        ttk.Button(btns, text="Open output folder", command=self.open_folder).grid(row=0, column=1, padx=4)
        ttk.Button(btns, text="Change folder...", command=self.change_folder).grid(row=0, column=2, padx=4)
        self.cancel_btn = ttk.Button(btns, text="Cancel", command=self.cancel, state="disabled")
        self.cancel_btn.grid(row=0, column=3, padx=4)

        root.protocol("WM_DELETE_WINDOW", self.close)
        root.after(100, self.poll)

    # ------------------------------------------------------------- input
    def choose(self) -> None:
        if self.busy():
            return
        files = filedialog.askopenfilenames(title="Choose side-view videos", filetypes=VIDEO_TYPES)
        self.add([Path(f) for f in files])

    def on_drop(self, event) -> None:
        self.add(dropped_paths(self.root, event.data))

    def add(self, paths: list[Path]) -> None:
        videos = [p for p in paths if p.is_file() and p.suffix.lower() in VIDEO_EXT]
        skipped = [p.name for p in paths if p not in videos]
        if skipped:
            messagebox.showwarning("Not a video", "Skipped:\n" + "\n".join(skipped))
        for v in videos:
            self.jobs.put(v)
        if videos and not self.busy():
            self.start_next()

    def change_folder(self) -> None:
        d = filedialog.askdirectory(title="Output folder", initialdir=str(self.out_dir))
        if d:
            self.out_dir = Path(d)
            if not self.busy():
                self.status.config(text=f"Output folder: {self.out_dir}")

    # ------------------------------------------------------------- work
    def busy(self) -> bool:
        return self.worker is not None and self.worker.is_alive()

    def start_next(self) -> None:
        try:
            video = self.jobs.get_nowait()
        except queue.Empty:
            self.cancel_btn.config(state="disabled")
            return
        self.cancel_flag.clear()
        self.cancel_btn.config(state="normal")
        self.result.config(text="", fg=ACCENT)
        self.bar["value"] = 0
        out = default_output(video, self.out_dir)
        args = (video, out, self.mode.get(), self.model.get())
        self.worker = threading.Thread(target=self.run_job, args=args, daemon=True)
        self.worker.start()

    def run_job(self, video: Path, out: Path, mode: str, model: str) -> None:
        def progress(stage: str, frac: float) -> None:
            self.events.put(("progress", video.name, stage, frac))
        try:
            r = render_video(video, out, mode=mode, model=model, progress=progress,
                             cancel=self.cancel_flag.is_set, csv_dir=self.out_dir)
            self.events.put(("done", video.name, r))
        except Cancelled:
            self.events.put(("cancelled", video.name))
        except Exception as e:                       # show it in the window, keep the app alive
            self.events.put(("error", video.name, f"{type(e).__name__}: {e}"))

    def poll(self) -> None:
        try:
            while True:
                self.handle(self.events.get_nowait())
        except queue.Empty:
            pass
        self.root.after(100, self.poll)

    def handle(self, ev: tuple) -> None:
        kind, name = ev[0], ev[1]
        left = self.jobs.qsize()
        more = f"  ({left} more waiting)" if left else ""
        if kind == "progress":
            stage, frac = ev[2], ev[3]
            # pose detection is ~90% of the time; drawing + writing the rest
            self.bar["value"] = 0.9 * frac if stage == "pose" else 0.9 + 0.1 * frac
            step = "1/2 detecting pose" if stage == "pose" else "2/2 drawing and saving"
            self.status.config(text=f"{name}: step {step}  {frac:.0%}{more}")
            return
        if kind == "done":
            r = ev[2]
            self.last_output = r.output
            self.play_btn.config(state="normal")
            errs = ", ".join(f"{k} {v}" for k, v in r.errors.items()) or "none"
            lines = [f"{name}: {r.reps} reps, {r.correct} correct (errors: {errs})"]
            lines += r.extra_lines
            self.result.config(text="\n".join(lines), fg=ACCENT)
            self.status.config(text=f"Saved {r.output}  [{r.codec}, {r.seconds:.0f} s]{more}")
            self.bar["value"] = 1.0
        elif kind == "cancelled":
            self.result.config(text=f"{name}: cancelled", fg=MUTED)
            while not self.jobs.empty():             # cancel = stop the whole queue
                self.jobs.get_nowait()
        elif kind == "error":
            self.result.config(text=f"{name}: failed - {ev[2]}", fg="#ff6b6b")
        self.worker = None
        self.start_next()

    # ------------------------------------------------------------- buttons
    def play(self) -> None:
        if self.last_output and self.last_output.exists():
            open_path(self.last_output)

    def open_folder(self) -> None:
        self.out_dir.mkdir(parents=True, exist_ok=True)
        open_path(self.out_dir)

    def cancel(self) -> None:
        self.cancel_flag.set()
        self.status.config(text="Cancelling...")

    def close(self) -> None:
        if self.busy() and not messagebox.askyesno("Quit", "A video is still being processed. Quit anyway?"):
            return
        self.cancel_flag.set()
        self.root.destroy()


def main() -> None:
    root = TkinterDnD.Tk() if TkinterDnD else tk.Tk()
    app = App(root)
    if len(sys.argv) > 1:                            # also works when files are dropped on a shortcut
        root.after(300, lambda: app.add([Path(a) for a in sys.argv[1:]]))
    root.mainloop()


if __name__ == "__main__":
    main()
