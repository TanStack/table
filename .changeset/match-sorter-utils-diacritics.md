---
'@tanstack/match-sorter-utils': patch
---

Ignore the diacritics that were still kept when `keepDiacritics` is off: accented Latin letters missing from the accent table (most of the Vietnamese ones), decomposed accents, Greek accents, the Russian ё, the Arabic hamza and vowel marks, and Hebrew vowel marks.
