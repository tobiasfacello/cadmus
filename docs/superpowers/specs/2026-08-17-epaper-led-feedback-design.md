# Visual feedback for the Cadmus e-Paper board

Date: 2026-08-17
Status: approved, ready for implementation planning

## Context

Cadmus runs headless on the attached device today. `main/boards/cadmus/esp32-s3-pico-headless/`
gives it voice (ES8311 over I2S) and Wi-Fi, and `Board::GetDisplay()` falls through to the
`NoDisplay` singleton — the device says nothing a person can see. Every state it is in (booting,
waiting for Wi-Fi credentials, listening, speaking, failing) is visible only on a serial console.

The hardware is a **Waveshare ESP32-S3-ePaper-1.54**: ESP32-S3-PICO-1-N8R8, 8 MB flash, 8 MB
octal PSRAM, a 1.54" 200×200 **black-and-white** SSD1681 e-Paper panel, ES8311 codec, SHTC3
sensor, PCF85063 RTC, microSD, and a lithium battery interface. The panel variant is confirmed:
black-and-white, which supports **partial refresh (~0.3 s)** in addition to full refresh (~2 s).
The four-colour 1.54G variant, which has no partial refresh and takes 12–16 s per update, is
**not** the target.

Waveshare publishes a xiaozhi board for this exact product
(`waveshareteam/ESP32-S3-ePaper-1.54`, `02_Example/XiaoZhi/V2-Src-XiaoZhi.zip`,
`main/boards/waveshare-s3-epaper-1.54/`). It contains a `CustomLcdDisplay : public LcdDisplay`
that drives the panel through LVGL with partial refresh, and a `board_power_bsp` power helper.
Cadmus already has the `LcdDisplay` base class and LVGL 9.2.2, so this port lands on existing
foundations rather than new ones.

## Goal

Make the device's state legible without a serial console, across four categories the owner asked
for: agent states, connectivity, power on/off, and errors.

## Non-goals

- Porting the emote/face engine. It targets a 360×360 colour LCD; a 200×200 one-bit panel with a
  0.3 s refresh needs its own visual language, and that is a separate design.
- Supporting the 1.54G four-colour variant.
- Exposing the SHTC3, RTC, microSD, or battery gauge as agent tools. Related hardware, separate
  work.
- Changing the push-to-talk interaction. The boot button keeps the behaviour shipped in
  `a06a57d`.

## Hardware reference

Verified against `user_config.h` and `config.h` in both Waveshare repositories; the two panel
variants share an identical pinout.

| Function | GPIO | Polarity |
|---|---|---|
| e-Paper DC / CS / SCK / MOSI / RST / BUSY | 10 / 11 / 12 / 13 / 9 / 8 | SPI3_HOST |
| e-Paper power enable | 6 | active **low** |
| Audio rail power enable | 42 | active **low** |
| Battery power latch | 17 | **high = stay on** |
| PWR button | 18 | — |
| BOOT button | 0 | — |
| Green user LED | 3 | active **low** |
| Audio I2S / codec I2C | 14, 15, 38, 16, 45, PA 46 / SDA 47, SCL 48 | already implemented |

**The battery latch is a live defect, not a new feature.** Nothing in the current firmware drives
GPIO17 high, so the board stays powered only because USB feeds it. On battery it cuts power the
moment the PWR button is released. Fixing this is part of this work.

**The green LED is unconfirmed on this variant.** `led_bsp.h` in the 1.54G repository defines
`LED_PIN_Green 3` with `LED_ON 0`, and defines the red LED as `-1` (absent; the red one is the
hardware-driven charge indicator). The black-and-white repository ships no `led_bsp`, and neither
board's `config.h` declares a LED — the 1.54G board's `config.h` explicitly sets
`BUILTIN_LED_GPIO GPIO_NUM_NC`. Implementation must verify GPIO3 on the physical device before
relying on it, and the design must degrade cleanly if it is absent.

## Architecture

Three independent units, each owning one concern.

### 1. Power control — `PowerRail`

A small class in the board directory owning the three power GPIOs. Named for what it does, not
for the vendor's `board_power_bsp`.

Responsibilities: drive the battery latch high at construction, switch the audio and e-Paper
rails, and cut everything for shutdown. It is the first thing the board constructor touches —
before I2C, before the codec, before the display — because until the latch is high the board is
one button-release away from dying.

Boot sequence, taken from the vendor board's `Power_Init()`:

1. latch battery on (GPIO17 high)
2. audio rail on (GPIO42 low)
3. e-Paper rail on (GPIO6 low)
4. wait until the PWR button (GPIO18) reads high — i.e. the person let go of the button

Step 4 matters: without it, a still-held power button at boot is read as a fresh press by the
shutdown handler and the device turns itself off immediately.

### 2. Display — `EpaperDisplay`

A port of the vendor's `CustomLcdDisplay`, subclassing Cadmus's existing `LcdDisplay` so the
whole `Display` API (`SetStatus`, `SetEmotion`, `SetChatMessage`, `ShowNotification`) works
without the rest of the firmware knowing the panel is e-Paper.

It owns the SSD1681 command set, the SPI transport, the LVGL flush callback, and the choice
between full and partial refresh. Everything above it talks to `Display`.

**Refresh policy** — the one genuinely new decision, because e-Paper is not a screen that can be
redrawn freely:

- **Full refresh** on first paint, on the shutdown screen, and every 30th partial refresh.
  Partial refresh leaves ghosting that accumulates; a periodic full refresh clears it.
- **Partial refresh** for every state and message change. At ~0.3 s this is fast enough to track
  a conversation.
- **Coalesce updates.** Bursts of `SetStatus`/`SetChatMessage` calls arriving faster than the
  panel can draw must collapse to the latest value rather than queueing, or the display runs
  permanently behind the conversation. A refresh in flight sets a dirty flag; the flush task
  redraws once when it finishes.

### 3. Status LED

No new class. Cadmus already ships `GpioLed`, whose `OnStateChanged()` (`main/led/gpio_led.cc:207`)
maps every device state to a brightness or blink pattern: fast blink while starting, slow blink
while configuring Wi-Fi, dim when idle, fade tracking voice activity while listening, bright while
speaking, fast blink while upgrading. The board only has to override `GetLed()` to return a
`GpioLed` on GPIO3 constructed with `output_invert = 1` for the active-low wiring.

If GPIO3 turns out not to drive a LED on this variant, the override is dropped and `Board::GetLed()`
returns `NoLed`; nothing else changes.

## Division of labour

The split follows from the physics: the LED costs microseconds, the panel costs 300 ms.

| | Green LED | e-Paper |
|---|---|---|
| Carries | fast, transient state | slow, persistent state |
| Agent states | listening / speaking / thinking, continuously | the current state as text |
| Connectivity | blink pattern while configuring | SSID and the `192.168.4.1` URL a person must type |
| Power | on at boot, off at shutdown | boot screen and a shutdown screen that **survives power loss** |
| Errors | fast blink | the actual error text |

The e-Paper's defining property is that **it retains its image with no power**. The shutdown
screen stays readable on a dead device — which is exactly the "is it off?" feedback requested,
and something no LED can do.

## State mapping

| Device state | LED | e-Paper |
|---|---|---|
| `kDeviceStateStarting` | fast blink | boot screen: "Cadmus", version, full refresh |
| `kDeviceStateWifiConfiguring` | slow blink | SSID + `http://192.168.4.1` |
| `kDeviceStateConnecting` | on | "Conectando…" |
| `kDeviceStateIdle` | dim | last reply, or the idle screen |
| `kDeviceStateListening` | fade with voice | "Escuchando" + live transcript via `SetChatMessage` |
| `kDeviceStateSpeaking` | bright | the reply text |
| `kDeviceStateUpgrading` | fast blink | "Actualizando" + progress |
| `kDeviceStateFatalError` | fast blink | the error text |
| shutting down | off | "Apagado" — full refresh, then rails cut |

The LED column needs no code: it is what `GpioLed::OnStateChanged()` already does. The e-Paper
column is driven by the existing `Display` calls the application already makes.

## Shutdown

A long press on the PWR button (GPIO18), following the vendor board:

1. draw the shutdown screen and **wait for the refresh to finish** — the vendor's fixed
   `vTaskDelay(1000)` is replaced by waiting on the panel's BUSY line, so the screen is
   guaranteed complete before power is cut
2. audio rail off
3. e-Paper rail off
4. battery latch off — the device is now unpowered, and the shutdown screen remains visible

## Risks

- **Ghosting.** Partial refresh accumulates artefacts. Mitigated by the every-30th full refresh;
  the interval may need tuning on the physical panel.
- **LVGL buffer sizing.** The vendor uses `buffer_len = 5000` bytes against a 200×200×1-bit
  framebuffer (5000 bytes exactly). Carry that value; it is not arbitrary.
- **Boot-time regression.** `PowerRail` runs before everything. A fault there bricks boot rather
  than degrading. It must be the smallest, most obvious code in the change.
- **App image size.** The app currently occupies 2,678,688 of the 3,080,192-byte OTA slot — 13%
  headroom. Adding LVGL widgets and the panel driver eats into that. Every build must report the
  image size, and dropping below ~5% headroom is a stop-and-reconsider signal.
- **GPIO3 strapping.** GPIO3 is a strapping pin (JTAG source select) on the ESP32-S3. Driving it
  as an output after boot is fine, but it must not be pulled during reset.

## Verification

No unit-test suite exists for this firmware; verification is a build plus the physical device.

1. Build clean — no `[ERROR]`, no `FAILED:`, fresh `merged-binary.bin`, image ≤ 8 MB, and report
   the app size against the 3,080,192-byte slot.
2. On hardware, over serial: boot reaches `wifi_configuring` with no panic, and the panel shows
   the SSID screen.
3. Confirm on the physical panel: boot screen, Wi-Fi screen, and a state change redrawing within
   about a second.
4. Confirm the green LED changes with state — or record that GPIO3 drives nothing.
5. **Battery test**: unplug USB with a battery attached; the device must stay on. This is the one
   check that proves the latch fix, and it cannot be done over serial.
6. Long-press PWR: the shutdown screen draws, the device powers off, and the screen stays readable
   afterwards.
