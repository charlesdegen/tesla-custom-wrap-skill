# Tesla custom audio reference

Both features require the **Pedestrian Warning System (PWS)**. Boombox plays through the external speaker. In Park, the horn plays the first five seconds of the selected sound. A longer recording can still be valid.

## Official owner’s manuals

The December 31, 2026 source review used Wayback Machine copies of Tesla’s US owner’s manual PDFs created October 23–24, 2026. The live Tesla site returned HTTP 403. The links below identify the original documents. Page numbers refer to those archived editions.

| Manual | Boombox in “Theater, Arcade, and Toybox” | Custom lock sound |
| --- | --- | --- |
| [Model 3](https://www.tesla.com/ownersmanual/model3/en_us/Owners_Manual.pdf) | p. 178 | p. 25 |
| [Model Y](https://www.tesla.com/ownersmanual/modely/en_us/Owners_Manual.pdf) | p. 190 | Same lock sound instructions |
| [Model X](https://www.tesla.com/ownersmanual/modelx/en_us/Owners_Manual.pdf) | p. 186 | Same lock sound instructions |
| [Cybertruck](https://www.tesla.com/ownersmanual/cybertruck/en_us/Owners_Manual.pdf) | p. 184 | Note absent. Support unverified. |

### Boombox USB

1. Tesla lists exFAT, MS-DOS FAT on Mac, ext3 and ext4. NTFS is unsupported.
2. Put **one folder** named `Boombox` at the drive root. Keep Dashcam on a separate drive. Use `audio usb --split-boombox-usb` to separate sounds from `Wraps/` and the root lock file. Keep the export README on the computer.
3. Place `.wav` and `.mp3` files directly inside `Boombox/`. Filenames can be any length and use only `A–Z`, `a–z`, `0–9`, period, dash and underscore. Drive capacity determines how many files fit. Only the first five alphabetically are selectable. Use `--prefix` to preserve input order with leading numbers.
4. Choose the sound in the **Toybox → Boombox** dropdown in Park. The five-second horn behavior is a playback rule. The manuals reviewed specify no Boombox duration, sample rate, bit depth, channel count or individual file-size limit.

On some Model 3 and Model Y vehicles built after approximately November 1, 2021, the center console USB ports only charge devices. Use the glove box USB port for data.

### Lock sound

The Model 3, Y and X manuals describe **Toybox → Boombox → Lock Sound** for locking the car from outside. Choose **USB** for a custom file.

- **Tesla release notes, transcribed by a third party.** [Custom Lock Sounds, 2023.44.25, December 6, 2023](https://tesladb.dev/releases/2023.44/custom-lock-sounds/) specifies `LockChime.wav` **under 1 MB** on a USB flash drive.
- **Secondary transfer guidance.** [Not a Tesla App, November 7, 2025](https://www.notateslaapp.com/news/3302/set-a-custom-lock-chime-sound-for-your-tesla-how-to-and-limitations) places that WAV at the drive root, outside all folders. Use one custom lock sound at a time.

## Recommendations and project checks

- [Tesla Lock Sound](https://teslalocksound.com/) recommends 44.1 kHz, 16-bit PCM and 1–5 seconds. The CLI defaults to mono 44.1 kHz, 16-bit PCM WAV. Lock validation checks exact, case-sensitive spelling and PCM audio in a WAV container. Other PCM bit depths and lock durations outside 1–5 seconds produce warnings. The CLI flags rates outside 44.1 and 48 kHz for either target. These are local compatibility choices.
- The lock validator interprets **under 1 MB** conservatively as **fewer than 1,000,000 bytes**, including headers. With the writer’s 44-byte header and two bytes per mono sample, 499,977 frames occupy 999,998 bytes. One more frame reaches 1,000,000 and fails. Use a shorter clip, mono or a lower rate. Only `--auto-fit` permits automatic shortening.
- Boombox folder validation previews the first five valid filenames using case-insensitive alphabetical order. Tesla does not define case ordering in the cited guidance. An explicit numeric prefix removes ambiguity. Resolve errors before relying on the list.
- Use a **local** export folder. A combined export is a staging convenience. A second folder conflicts with Tesla’s one-folder instruction, and compatibility with additional root files is unverified. Copy only the listed contents to the appropriate drives. The CLI neither formats media nor verifies vehicle acceptance.

## Unverified or outside scope

Cybertruck custom lock sounds remain unverified. The source review found no official custom **unlock** sound. Light Show supports multiple custom shows on USB, but this review did not establish show file formats. Megaphone projects the driver’s voice and takes no audio file.
