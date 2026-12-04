"""Terminal look of the first-run setup: a banner, numbered questions, a summary card (drawn with rich).

Questions are read from the stream that is passed in (the terminal, even when the installer itself is piped
through `curl … | sh`). Colours follow the terminal: they are dropped when the output is not a terminal or
NO_COLOR is set. Without rich installed everything is printed as plain text.
"""

import getpass
import sys

try:
    from rich import box
    from rich.console import Console
    from rich.padding import Padding
    from rich.panel import Panel
    from rich.table import Table
    from rich.text import Text

    console = Console(highlight=False)
except ImportError:  # plain text
    console = None

ACCENT = "bold bright_cyan"


def banner(title: str, subtitle: str = "") -> None:
    if console is None:
        print(f"\n  {title}\n  {'─' * len(title)}")
        if subtitle:
            print(f"  {subtitle}")
        return
    text = Text(title, style="bold bright_white")
    if subtitle:
        text.append(f"\n{subtitle}", style="dim")
    console.print()
    console.print(
        Panel(text, box=box.ROUNDED, border_style="bright_cyan", padding=(1, 3)),
    )


def step(number: int, total: int, title: str, hint: str = "") -> None:
    """Heading of one question."""
    if console is None:
        print(f"\n  [{number}/{total}] {title}")
        if hint:
            print(f"      {hint}")
        return
    console.print()
    console.print(
        Text.assemble(
            (f" {number}/{total} ", "bold black on bright_cyan"),
            ("  "),
            (title, "bold bright_white"),
        )
    )
    if hint:
        console.print(Padding(Text(hint, style="dim"), (0, 2, 0, 6)))


def _prompt(label: str, default: str = "") -> None:
    if console is None:
        sys.stdout.write(f"      {label}{f' [{default}]' if default else ''}: ")
    else:
        text = Text.assemble(("    › ", ACCENT), (label, "bright_white"))
        if default:
            text.append(f" [{default}]", style="dim")
        text.append(": ")
        console.print(text, end="")
    sys.stdout.flush()


def ask(stream, label: str, default: str) -> str:
    _prompt(label, default)
    try:
        answer = stream.readline()
    except KeyboardInterrupt:
        raise SystemExit("\nSetup cancelled.") from None
    return answer.strip() or default


def ask_yes_no(stream, label: str, default: bool) -> bool:
    answer = ask(stream, label, "Y/n" if default else "y/N").lower()
    if answer in {"y/n"}:
        return default
    return not answer.startswith("n") if default else answer.startswith("y")


def ask_secret(label: str) -> str:
    """Typed without echo. getpass opens the terminal itself, so it works when the installer is piped."""
    if console is None:
        prompt = f"      {label}: "
    else:
        with console.capture() as capture:
            console.print(
                Text.assemble(("    › ", ACCENT), (label, "bright_white"), ": "), end=""
            )
        prompt = capture.get()
    try:
        return getpass.getpass(prompt)
    except (EOFError, KeyboardInterrupt):
        raise SystemExit("\nSetup cancelled.") from None


def ok(message: str) -> None:
    if console is None:
        print(f"      {message}")
    else:
        console.print(Text.assemble(("      ✓ ", "bold green"), (message, "green")))


def problem(message: str) -> None:
    """A rejected answer; the question is asked again."""
    if console is None:
        print(f"      {message}")
    else:
        console.print(Text.assemble(("      ✗ ", "bold red"), (message, "red")))


def summary(title: str, rows: list[tuple[str, str, str]], footer: str = "") -> None:
    """rows: (label, value, kind) — kind: "" · "secret" (stands out) · "link" · "dim"."""
    if console is None:
        print(f"\n  {title}\n")
        for label, value, _kind in rows:
            print(f"    {label:<12}: {value}")
        if footer:
            print(f"\n  {footer}")
        return
    styles = {
        "secret": "bold bright_yellow",
        "link": "bold bright_cyan underline",
        "dim": "dim",
    }
    table = Table.grid(padding=(0, 2))
    table.add_column(style="dim", no_wrap=True)
    table.add_column(overflow="fold")
    for label, value, kind in rows:
        table.add_row(label, Text(value, style=styles.get(kind, "bright_white")))
    console.print()
    console.print(
        Panel(
            table,
            title=Text(f"✓ {title}", style="bold green"),
            title_align="left",
            subtitle=Text(footer, style="dim") if footer else None,
            subtitle_align="left",
            box=box.ROUNDED,
            border_style="green",
            padding=(1, 2),
        )
    )


def warning(title: str, message: str) -> None:
    if console is None:
        print(f"\n  {title}: {message}")
        return
    console.print(
        Panel(
            Text(message, style="yellow"),
            title=Text(f"! {title}", style="bold yellow"),
            title_align="left",
            box=box.ROUNDED,
            border_style="yellow",
            padding=(0, 2),
        )
    )


def tip(message: str) -> None:
    if console is None:
        print(f"\n  Tip: {message}")
    else:
        console.print(
            Padding(Text.assemble(("Tip  ", "bold magenta"), (message, "dim")), (0, 2))
        )


def command(label: str, text: str) -> None:
    """One line naming a command to run next."""
    if console is None:
        print(f"\n  {label}  {text}\n")
    else:
        console.print()
        console.print(
            Text.assemble((f"  {label}  ", "bright_white"), (text, "bold bright_green"))
        )
        console.print()


def plain(message: str) -> None:
    if console is None:
        print(message)
    else:
        console.print(Text(message, style="dim"))
