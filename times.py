"""Shared helpers for reading and writing times."""

import re

DAYS = ("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")


def clock_minutes(clock):
    """'07:30' -> 450. '24:00' means midnight at the end of the day."""
    hour, minute = map(int, clock.split(":"))
    if not ((0 <= hour < 24 and 0 <= minute < 60) or (hour == 24 and minute == 0)):
        raise ValueError(f"Invalid time {clock!r}. Use HH:MM.")
    return hour * 60 + minute


def day_range(text):
    """'Mon-Thu' -> [1, 2, 3, 4]. 'Sat-Sun' wraps around the week."""
    first, _, last = text.partition("-")
    start = DAYS.index(first)
    length = (DAYS.index(last or first) - start) % 7 + 1
    return [(start + step) % 7 for step in range(length)]


def friendly_time(clock):
    minutes = clock_minutes(clock) % (24 * 60)
    if minutes == 0:
        return "midnight"
    if minutes == 12 * 60:
        return "noon"
    hour, minute = divmod(minutes, 60)
    ending = "am" if hour < 12 else "pm"
    return f"{hour % 12 or 12}{f':{minute:02}' if minute else ''}{ending}"


def friendly_range(rule):
    days_later = rule.get("closeDaysLater", 0)
    if rule["open"] == "00:00" and rule["close"] == "24:00":
        return "24 hours"
    closing = friendly_time(rule["close"])
    if days_later > 1:
        closing += f" {DAYS[(day_range(rule['days'])[0] + days_later) % 7]}, nonstop"
    return f"{friendly_time(rule['open'])}–{closing}"


def parse_typed_time(value):
    """Read a time someone typed in a cell: 7am, 7:30 PM, 19:00, midnight, or an Excel time."""
    text = str(value).strip().lower()
    if not text:
        return None
    if re.fullmatch(r"0?\.\d+", text):  # Excel stores a formatted time as a fraction of a day.
        minutes = round(float(text) * 24 * 60)
        return f"{minutes // 60:02}:{minutes % 60:02}"
    text = re.sub(r"[.\s]", "", text)
    if text in {"midnight", "12midnight"}:
        return "24:00"
    if text in {"noon", "12noon"}:
        return "12:00"
    match = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?(am|pm|a|p)?", text)
    if not match or not (match[2] or match[3]):
        raise ValueError(f"couldn't read the time {value!r}, try something like 7:30pm")
    hour, minute, ending = int(match[1]), int(match[2] or 0), match[3]
    if ending:
        hour = hour % 12 + (12 if ending.startswith("p") else 0)
    if hour > 23 or minute > 59:
        raise ValueError(f"couldn't read the time {value!r}, try something like 7:30pm")
    return f"{hour:02}:{minute:02}"
