#!/usr/bin/env python3
"""Regenerate the README figures.

Every image in the README comes from here, so a change to the card is
re-shot rather than re-cropped. Run `node demo/server.js` first, then:

    python3 demo/shots.py            # all figures
    python3 demo/shots.py age-tiers  # one, by name

The labels are why this is a script rather than a shell one-liner: they
carry markup and spaces, they must survive URL encoding, and a literal
comma in one would split the spec it belongs to.
"""

import argparse
import os
import queue
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, urlencode

CHROME = os.environ.get("CHROME_BIN", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
BASE = os.environ.get("SHOT_BASE", "http://localhost:3000/demo/shot.html")
LIGHT_ONLY_FIGURES = frozenset({"social-preview"})

TRENDS = [
    "rising_quickly",
    "rising",
    "rising_slightly",
    "steady",
    "falling_slightly",
    "falling",
    "falling_quickly",
]

LANGUAGES = [
    ("ru-RU", "Русский"),
    ("de-DE", "Deutsch"),
    ("ja-JP", "日本語"),
    ("fr-FR", "Français"),
]


def spec(shape, value, trend, **options):
    """One card. Options are encoded here so callers can pass plain text."""
    if "," in str(options.get("label", "")):
        raise ValueError("a label may not contain a comma: it splits the spec")
    tail = ";".join(f"{k}={quote(str(v), safe='')}" for k, v in options.items())
    return f"{shape}:{value}:{trend}" + (f":{tail}" if tail else "")


# Window sizes are the stage plus its 48px padding, and a captioned figure
# needs roughly 36px more height per row than the card itself.
FIGURES = {
    "hero": (
        "904,476",
        "sugartv-card-hero.png",
        [
            spec("380x140", value, trend, age=age, rel=1, pred=0, label=label)
            for value, trend, age, label in (
                (112, "steady", 2, "<b>In range</b>"),
                (214, "rising", 1, "<b>High</b>"),
                (52, "falling", 3, "<b>Urgent low</b>"),
                (145, "rising", 25, "<b>No new readings</b>"),
            )
        ],
    ),
    # Uploaded by hand as the repository's social preview; not in the README.
    "social-preview": (
        "640,320",
        "demo/social-preview.png",
        [
            spec("248x104", 112, "steady", age=2, rel=1, pred=0),
            spec("248x104", 52, "falling", age=3, rel=1, pred=0),
        ],
        {
            "title": "SugarTV Card",
            "tagline": "Your glucose on your Home Assistant dashboard",
        },
    ),
    "layouts": (
        "1152,432",
        "sugartv-card-layouts.png",
        [
            spec(
                shape,
                145,
                "rising",
                age=3,
                rel=1,
                pred=0,
                label=f"<b>{shape.replace('x', ' × ')} px</b>",
            )
            for shape in ("260x110", "440x160", "260x300")
        ],
    ),
    "views": (
        "1300,290",
        "sugartv-card-views.png",
        [
            spec("560x200", 145, "rising", label="<b>classic</b>"),
            spec("560x200", 145, "rising", view="compact", label="<b>compact</b>"),
        ],
    ),
    "zones": (
        "1152,216",
        "sugartv-card-zones.png",
        [
            spec("320x120", 52, "falling_quickly"),
            spec("320x120", 120, "rising_slightly"),
            spec("320x120", 210, "rising"),
        ],
    ),
    "age-tiers": (
        "1212,290",
        "sugartv-card-age-tiers.png",
        [
            spec(
                "340x130",
                145,
                "rising",
                age=2,
                dim=1,
                pred=0,
                label="<b>Current</b><br>full strength",
            ),
            spec(
                "340x130",
                145,
                "rising",
                age=8,
                dim=1,
                pred=0,
                label="<b>A poll missed</b><br>the card fades",
            ),
            spec(
                "340x130",
                145,
                "rising",
                age=20,
                dim=1,
                pred=0,
                label="<b>Three missed</b><br>faded and greyed",
            ),
        ],
    ),
    "relative-time": (
        "824,290",
        "sugartv-card-relative-time.png",
        [
            spec(
                "340x130",
                145,
                "rising",
                age=7,
                pred=0,
                label="<b>Default</b><br>the clock",
            ),
            spec(
                "340x130",
                145,
                "rising",
                age=7,
                rel=1,
                pred=0,
                label="<b>relative_time</b><br>the reading's age",
            ),
        ],
    ),
    "trends": (
        "1120,420",
        "sugartv-card-trends.png",
        [
            spec("220x104", 145, trend, pred=0, label=f"<b>{trend}</b>")
            for trend in TRENDS
        ],
    ),
    "insulin": (
        "856,254",
        "sugartv-card-insulin.png",
        [
            spec(
                "340x130",
                145,
                "rising",
                iob=1.25,
                label="<b>insulin_value</b><br>above the reading",
            ),
            spec(
                "340x130",
                145,
                "rising",
                iob=1.25,
                pred=0,
                label="<b>forecast off</b><br>insulin on its own",
            ),
        ],
    ),
    "languages": (
        "1280,260",
        "sugartv-card-languages.png",
        [
            spec(
                "260x110",
                145,
                "rising",
                age=7,
                rel=1,
                pred=0,
                loc=code,
                label=f"<b>{name}</b>",
            )
            for code, name in LANGUAGES
        ],
    ),
}


def shoot(name: str, theme: str = "light", profile_dir: Path | None = None) -> None:
    window, out, specs, *page = FIGURES[name]
    url = f"{BASE}?specs=" + ",".join(specs)
    for params in page:
        url += "&" + urlencode(params, quote_via=quote)
    if theme == "dark":
        out = str(Path(out).with_stem(f"{Path(out).stem}-dark"))
        url += "&theme=dark"
    headless_flag = "--headless" if "headless-shell" in Path(CHROME).name else "--headless=new"

    def _run(profile: Path) -> None:
        subprocess.run(
            [
                CHROME,
                headless_flag,
                "--disable-gpu",
                "--hide-scrollbars",
                f"--user-data-dir={profile}",
                "--force-device-scale-factor=2",
                "--virtual-time-budget=8000",
                f"--window-size={window}",
                f"--screenshot={out}",
                url,
            ],
            check=True,
            capture_output=True,
        )

    if profile_dir is not None:
        _run(profile_dir)
    else:
        with tempfile.TemporaryDirectory(prefix="sugartv-shot-") as tmpdir:
            _run(Path(tmpdir) / "profile")
    print(f"{out}  ({window}, {theme})")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--theme",
        choices=("light", "dark", "both"),
        default="both",
        help="Which color theme(s) to capture (default: both).",
    )
    parser.add_argument("figures", nargs="*", help="Figure names to capture (default: all).")
    args = parser.parse_args(argv)

    wanted = args.figures or list(FIGURES)
    unknown = [name for name in wanted if name not in FIGURES]
    if unknown:
        sys.exit(f"unknown figure(s): {', '.join(unknown)}")
    themes = ("light", "dark") if args.theme == "both" else (args.theme,)
    jobs = [
        (name, theme)
        for name in wanted
        for theme in themes
        if not (theme == "dark" and name in LIGHT_ONLY_FIGURES)
    ]
    if not jobs:
        return 0
    workers = min(4, len(jobs))
    with tempfile.TemporaryDirectory(prefix="sugartv-shots-") as tmpdir:
        pool: queue.Queue[Path] = queue.Queue()
        for i in range(workers):
            pool.put(Path(tmpdir) / f"profile-{i}")

        def _worker(job: tuple[str, str]) -> None:
            profile = pool.get()
            try:
                shoot(job[0], theme=job[1], profile_dir=profile)
            finally:
                pool.put(profile)

        with ThreadPoolExecutor(max_workers=workers) as ex:
            list(ex.map(_worker, jobs))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
