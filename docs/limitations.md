---
title: Limitations
description: What Date Range Picker does not do.
order: 7
---

# Limitations

- **Times are to the minute, on the Dataverse user's clock.** From 0.3.0 the
  control binds **Date and Time** columns as well as Date Only ones, and offers
  a time box beside each date. The time shown and the time typed are both on
  the clock of the *Dataverse user* — the timezone in their personal options,
  which is what every other date on the form uses — and not the browser's,
  which can differ by an hour or more. The box works in minutes; a column that
  already holds seconds keeps them until the time is changed.

- **In a canvas app the clock is the device's, and a time has to be asked
  for.** A canvas app has no Dataverse user time zone and no column to follow,
  so dates and times are shown on the clock of the browser or phone the app
  runs on. It also cannot tell the control whether a value is a date or a date
  and time, so `time` left on `auto` means whole days there; set it to `show`
  for a time box. Versions before 0.3.2 got both wrong in a canvas app — see
  [Migration](migration).

- **A Time Zone Independent column holds a wall clock, and so does the box.**
  Nothing is converted for that behaviour: 08:30 typed is 08:30 stored and
  08:30 shown to every user, wherever they are. That is what the behaviour is
  for, and the control does not second-guess it.

- **The calendar is the control's own, not Fluent's and not the browser's.**
  Fluent's date picker lives in a package the Power Platform does not provide, so
  using it would mean bundling it and roughly five times the download for every
  user. This calendar is built on the Fluent design tokens the platform *does*
  provide, so it matches the form — but it is this control's code, and anything
  Fluent's picker gains in a later release does not arrive here for free. The
  typed **From** and **To** fields inside the popover are still the browser's
  own `<input type="date">`, so they look and behave like the operating
  system's.

- **Built-in quick ranges come from a list.** `presets` picks from the tokens
  in the [API reference](api), which cover days (any `lastN` or `nextN` up to
  366), weeks, months, quarters, years and the fiscal year. Unknown tokens are
  ignored rather than treated as an error, so a typo costs one button rather
  than the rail.

- **Ranges of your own are fixed, repeating or a relabelled token.** From
  0.5.0 `ranges` adds up to 20 named ranges: two fixed days, a run of
  equal periods from a start day (a sprint), or a built-in token under your
  own label. A range counted from something other than today and the calendar,
  such as the record's own dates or a holiday calendar, is not configurable;
  that is a business rule. A label in several languages falls back to English
  (`1033`), then to the lowest language code, not to the one written first,
  because a JSON object's numeric keys come back in numeric order.

- **A long list of ranges lives in a web resource.** A model-driven form
  refuses a typed property value over 100 characters, so more than a range or
  two has to be a web resource, named in `ranges`. It is fetched once per page
  and must be published; an unpublished change is not seen. A canvas app runs
  off the environment's address and cannot fetch a web resource by name, so
  there `ranges` has to hold the list itself (a formula has no 100-character
  limit).

- **A range's length is counted in calendar days.** `minLength` and
  `maxLength` count both ends, every day of the week alike. Working days,
  weekends and holidays are not modelled.

- **The fiscal year has a start month, and quarters of three months.** `org`
  reads the start month from the organisation's Fiscal Year Settings, and a
  month named in `fiscalYearStart` overrides it. Fiscal *periods* of other
  shapes (four-week periods, 4-4-5 calendars, a start day other than the first
  of the month) are not modelled: a fiscal range always begins on the first of
  a month. In a canvas app, in the hub's demo, or for a user the read is refused
  to, the organisation's setting cannot be read and the fiscal year starts in
  January. Name the month to get it everywhere.

- **Weeks start where the organisation says.** The first day of the week, the day
  names and the month names all come from the user's Dataverse date settings.
  There is no property to override them, and a host that publishes no date
  settings — a canvas app, or `npm start` — falls back to Sunday-first English
  column headers while every date shown still uses the platform's own formatting.

- **Week numbers are the control's own count, and one number to a row.**
  From 0.5.0 `weekNumbers` shows them by the user's date settings or by
  ISO 8601. They are not the platform's `getWeekOfYear`, which on a form
  answered neither (it counts from the first full week, from Sunday). The
  platform's own date picker shows no week numbers, so there is nothing on the
  form to differ from. A week that crosses the new year has one number: under
  the "week holding 1 January" rule its December days are week 1 of the new
  year, where .NET's own count would call them week 53 of the old.

- **Rolling bounds count whole days from the device's today.** `minDays` and
  `maxDays` move with the date, and they move at the device's midnight, not
  the Dataverse user's. For the hours when the two disagree, the window is a
  day off from the user's point of view. A bound relative to something other
  than today, such as the record's created date or another column, is not
  configurable: that is a business rule.

- **In a canvas app the rolling bounds have to be set.** Studio fills an unset
  number with `0`, which `minDays` and `maxDays` read as today, so a picker
  left with both offers no other day. Give each a number, `-36500` and `36500`
  for no limit; see [Canvas apps](canvas). A model-driven form is not affected:
  an unset bound there is no bound.

- **The picker is read-only unless both columns are writable.** The control edits
  one range, and half a range is not one — so a read-only end date, or an end date
  the user may not see, leaves the whole picker read-only rather than opening a
  calendar that can only commit one end. What the user *may* read is still shown:
  a denied column reads "Hidden" rather than blank.

- **A Date Only column still wants the Date Only *behaviour*, not just the
  format.** Dataverse lets each column be User Local, Date Only or Time Zone
  Independent, and this is separate from the column's format — a column can
  read as Date Only in the maker portal while behaving as **User Local**, which
  stores the value as UTC. On such a column a whole day is kept as an instant,
  so it can come back as the day before or after for anyone whose timezone
  differs from the one it was saved in. The symptom is unmistakable once seen:
  a range saved as 6 Sep – 31 Oct reads back as 5 Sep – 30 Oct, both ends off
  by exactly one day.

  From 0.2.5 the control reads each column's **Behavior** and handles both: a
  Date Only column hands its value over at UTC midnight and the day is read from
  there, while a User Local column is a real instant and is read locally. Dates
  are written back at midday in whichever frame the column uses, so neither
  conversion can land on a day boundary.

  **Date Only is still the right behaviour for a date range**, because it stores
  a day rather than a moment — but the control no longer depends on your
  choosing it. If you do change it, note that the change is one-way and does not
  convert existing rows.

- **Validation blocks the write, not the save.** An invalid pair is never handed to
  the platform, so the columns keep their previous values and the form can still be
  saved with them. If a range must exist before saving, mark the columns required.

- **Five languages.** English, Spanish, French, German and Japanese. Any other user
  language falls back to English. Adding one is a `.resx` file and a line in the
  manifest — [open an issue](https://github.com/pcfhub/pcf-date-range-picker/issues).
