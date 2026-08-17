# e-Paper and LED Visual Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the Cadmus device visible state — a 200×200 e-Paper panel driven through the existing `Display` API, a status LED, and a battery latch that stops the board dying when USB is unplugged.

**Architecture:** Three independent units inside the existing board directory. `PowerRail` owns the three power GPIOs and runs before anything else. `EpaperDisplay` ports Waveshare's `CustomLcdDisplay` onto Cadmus's `LcdDisplay` base so the whole `Display` API works unchanged. The status LED needs no new class — Cadmus's `GpioLed` already maps every device state to a blink pattern, so the board only overrides `GetLed()`.

**Tech Stack:** ESP-IDF v6.0.2, C++, FreeRTOS, LVGL 9.2.2, SSD1681 e-Paper controller over SPI3.

**Spec:** `docs/superpowers/specs/2026-08-17-epaper-led-feedback-design.md`

## Global Constraints

- **ESP-IDF v6.0.2**, at `~/esp/esp-idf`. Activate with `. ~/esp/esp-idf/export.sh` in every shell that builds.
- Build command: `python3 scripts/build.py cadmus/esp32-s3-pico-headless`, from `/Users/tobiasfacello/src/cadmus/apps/firmware/apollo-firmware`.
- **`scripts/build.py` exits 0 even when the build fails.** A build passed only if the output contains neither `[ERROR]` nor `FAILED:` **and** `build/merged-binary.bin` has a newer mtime than before the run. Record the mtime before and after. Never report a build as passing on exit code alone.
- **This firmware has no unit-test suite.** The verification cycle is: build clean → report app image size → controller flashes and checks hardware. Implementers **must not flash the device**; the controller owns hardware verification.
- **App size budget:** the app image must fit the 3,080,192-byte OTA slot. It was 2,678,688 bytes (13% headroom) before this work. **Every task reports the app image size and remaining headroom.** Below ~5% headroom is a stop-and-report signal, not something to push through.
- `merged-binary.bin` must stay ≤ 8,388,608 bytes (the chip's flash).
- Do not hand-edit generated or vendored output: `build/`, `managed_components/`, the generated `sdkconfig`, `main/assets/lang_config.h`. `sdkconfig.defaults*` and the board's `config.json` are source.
- Core code depends on `Board` interfaces, never on a concrete board class or its `config.h`. Board-specific behaviour stays inside the board directory.
- Do not modify the `waveshare/esp32-s3-touch-lcd-1.85c` board or `partitions/`.
- Format only the C/C++ files you touch, with the repository `.clang-format`. No mass reformatting.
- Follow this firmware's existing C++ style (the xiaozhi fork's conventions: `snake_case` filenames, `PascalCase` types, `Initialize*` helper methods), **not** the TypeScript conventions in the repo-root `CLAUDE.md`. `apps/firmware/apollo-firmware/AGENTS.md` binds here.
- Exact hardware pin values, all load-bearing:
  - e-Paper: `SPI3_HOST`, DC 10, CS 11, SCK 12, MOSI 13, RST 9, BUSY 8, 200×200
  - Power: e-Paper enable GPIO6 (active **low**), audio rail GPIO42 (active **low**), battery latch GPIO17 (**high = stay on**)
  - Buttons: PWR 18, BOOT 0
  - Green LED: GPIO3, active **low**
- **Vendor reference sources** (read-only; port from these, do not copy blindly):
  `/private/tmp/claude-501/-Users-tobiasfacello-src-cadmus/00a2de7c-664c-49d6-882b-e33cbc601292/scratchpad/xz-bw/V2-Src-XiaoZhi/main/boards/waveshare-s3-epaper-1.54/`
  containing `board_power_bsp.{h,cc}` (61 lines), `custom_lcd_display.{h,cc}` (420 lines), `waveshare-s3-epaper-1.54.cc` (117 lines), and `config.h`.
- **Cadmus's class hierarchy differs from the vendor's.** Here it is `Display` ← `LvglDisplay` ← `LcdDisplay` ← `SpiLcdDisplay`. `LcdDisplay`'s constructor is **protected** with signature `LcdDisplay(esp_lcd_panel_io_handle_t panel_io, esp_lcd_panel_handle_t panel, int width, int height)` (`main/display/lcd_display.h:42-43`) — it takes no offset/mirror/swap arguments, unlike the vendor's base. Adapt; do not assume the vendor's signature.

---

### Task 1: Power rail and battery latch

The device currently dies the moment USB is unplugged, because nothing drives GPIO17. This task fixes that and adds the PWR-button shutdown. It comes first because the display's own power rail (GPIO6) is switched here, and because a fault in this code bricks boot rather than degrading — it must land and be verified on its own.

**Files:**
- Create: `main/boards/cadmus/esp32-s3-pico-headless/power.h`
- Create: `main/boards/cadmus/esp32-s3-pico-headless/power.cc`
- Modify: `main/boards/cadmus/esp32-s3-pico-headless/config.h`
- Modify: `main/boards/cadmus/esp32-s3-pico-headless/esp32-s3-pico-headless.cc`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `class PowerRail` with exactly these public methods, which Task 2 relies on:
  - `PowerRail(gpio_num_t epaper_enable_pin, gpio_num_t audio_enable_pin, gpio_num_t battery_latch_pin)`
  - `void LatchBatteryOn()` / `void LatchBatteryOff()`
  - `void EnableAudioRail()` / `void DisableAudioRail()`
  - `void EnableEpaperRail()` / `void DisableEpaperRail()`
  Also produces the board member `PowerRail* power_rail_` and the `config.h` macros named below.

- [ ] **Step 1: Add the pin macros to `config.h`**

Append to `main/boards/cadmus/esp32-s3-pico-headless/config.h`, before the `#endif`:

```c
#define EPAPER_POWER_ENABLE_PIN GPIO_NUM_6
#define AUDIO_POWER_ENABLE_PIN  GPIO_NUM_42
#define BATTERY_LATCH_PIN       GPIO_NUM_17
#define POWER_BUTTON_GPIO       GPIO_NUM_18
```

- [ ] **Step 2: Write `power.h`**

```c
#ifndef _CADMUS_POWER_H_
#define _CADMUS_POWER_H_

#include <driver/gpio.h>

// The board cuts its own battery power unless the latch pin is driven high
// early at boot; the e-Paper and audio rails are active low.
class PowerRail {
public:
    PowerRail(gpio_num_t epaper_enable_pin, gpio_num_t audio_enable_pin,
              gpio_num_t battery_latch_pin);

    void LatchBatteryOn();
    void LatchBatteryOff();
    void EnableAudioRail();
    void DisableAudioRail();
    void EnableEpaperRail();
    void DisableEpaperRail();

private:
    const gpio_num_t epaper_enable_pin_;
    const gpio_num_t audio_enable_pin_;
    const gpio_num_t battery_latch_pin_;
};

#endif // _CADMUS_POWER_H_
```

- [ ] **Step 3: Write `power.cc`**

Configure all three pins as outputs in the constructor (one `gpio_config_t` with a combined
`pin_bit_mask`, `GPIO_MODE_OUTPUT`, interrupts disabled), then implement the six setters. Polarity,
taken from the vendor's `board_power_bsp.cc` — get this right, it is inverted between rails:

```c
void PowerRail::EnableEpaperRail()  { gpio_set_level(epaper_enable_pin_, 0); }
void PowerRail::DisableEpaperRail() { gpio_set_level(epaper_enable_pin_, 1); }
void PowerRail::EnableAudioRail()   { gpio_set_level(audio_enable_pin_, 0); }
void PowerRail::DisableAudioRail()  { gpio_set_level(audio_enable_pin_, 1); }
void PowerRail::LatchBatteryOn()    { gpio_set_level(battery_latch_pin_, 1); }
void PowerRail::LatchBatteryOff()   { gpio_set_level(battery_latch_pin_, 0); }
```

Use `ESP_ERROR_CHECK_WITHOUT_ABORT` on `gpio_config` — a failure here must be logged, not a boot panic.

- [ ] **Step 4: Wire it into the board constructor, first**

In `esp32-s3-pico-headless.cc`, add a `PowerRail* power_rail_` member and an `InitializePowerRail()`
method, and call it as the **first** statement of the constructor body — before `InitializeCodecI2c()`,
before `InitializeButtons()`:

```c
void InitializePowerRail() {
    power_rail_ = new PowerRail(EPAPER_POWER_ENABLE_PIN, AUDIO_POWER_ENABLE_PIN, BATTERY_LATCH_PIN);
    power_rail_->LatchBatteryOn();
    power_rail_->EnableAudioRail();
    power_rail_->EnableEpaperRail();
    // The shutdown handler reads the same pin the person is still holding at
    // boot; waiting for release keeps that press from being read as a request
    // to power straight back off.
    while (!gpio_get_level(POWER_BUTTON_GPIO)) {
        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
```

`POWER_BUTTON_GPIO` must be configured as an input before this loop reads it. Add that
configuration; do not assume the `Button` class has run yet — it has not, the constructor's member
initializer list runs first but `Button` does not necessarily set the direction you need for this
read.

- [ ] **Step 5: Add the PWR button shutdown**

Add a `Button power_button_` member initialized with `POWER_BUTTON_GPIO` in the constructor's
initializer list, and register a long-press handler in `InitializeButtons()`:

```c
power_button_.OnLongPress([this]() {
    auto display = GetDisplay();
    display->SetChatMessage("system", "Apagado");
    // e-Paper keeps its image without power, so the shutdown screen has to be
    // fully drawn before the rails go down or it freezes half-rendered.
    vTaskDelay(pdMS_TO_TICKS(2000));
    power_rail_->DisableAudioRail();
    power_rail_->DisableEpaperRail();
    power_rail_->LatchBatteryOff();
});
```

The 2000 ms delay is a placeholder that Task 2 replaces with a wait on the panel's BUSY line. Leave
the comment above it saying so — until Task 2 lands there is no display to wait on.

- [ ] **Step 6: Build and verify**

```bash
. ~/esp/esp-idf/export.sh
cd /Users/tobiasfacello/src/cadmus/apps/firmware/apollo-firmware
stat -f '%Sm %z' -t '%H:%M:%S' build/merged-binary.bin   # record BEFORE
python3 scripts/build.py cadmus/esp32-s3-pico-headless 2>&1 | tee /tmp/task1-build.log
grep -c '\[ERROR\]' /tmp/task1-build.log   # must be 0
grep -c 'FAILED:' /tmp/task1-build.log     # must be 0
stat -f '%Sm %z' -t '%H:%M:%S' build/merged-binary.bin   # must be NEWER
stat -f '%z' build/xiaozhi.bin             # report vs 3080192
```

Report the app size and headroom percentage.

- [ ] **Step 7: Commit**

```bash
git add main/boards/cadmus/esp32-s3-pico-headless/
git commit -m "feat(boards): hold the battery latch and add PWR-button shutdown"
```

---

### Task 2: e-Paper display

Port the vendor's `CustomLcdDisplay` so the panel is driven through Cadmus's `Display` API. This is the largest task: a 420-line driver adapted onto a different base class.

**Files:**
- Create: `main/boards/cadmus/esp32-s3-pico-headless/epaper.h`
- Create: `main/boards/cadmus/esp32-s3-pico-headless/epaper.cc`
- Modify: `main/boards/cadmus/esp32-s3-pico-headless/config.h`
- Modify: `main/boards/cadmus/esp32-s3-pico-headless/esp32-s3-pico-headless.cc`

**Interfaces:**
- Consumes: `PowerRail` from Task 1 — specifically `EnableEpaperRail()`, already called in `InitializePowerRail()` before this display is constructed. Do not re-enable it.
- Produces: `class EpaperDisplay : public LcdDisplay`, constructed as
  `EpaperDisplay(const EpaperSpiConfig& spi_config, int width, int height)`, plus
  `bool EpaperDisplay::WaitUntilIdle(int timeout_ms)` which Task 1's shutdown handler switches to.
  The board's `GetDisplay()` override returns it.

- [ ] **Step 1: Add the e-Paper pin macros to `config.h`**

```c
#define EPAPER_SPI_HOST   SPI3_HOST
#define EPAPER_DC_PIN     GPIO_NUM_10
#define EPAPER_CS_PIN     GPIO_NUM_11
#define EPAPER_SCK_PIN    GPIO_NUM_12
#define EPAPER_MOSI_PIN   GPIO_NUM_13
#define EPAPER_RST_PIN    GPIO_NUM_9
#define EPAPER_BUSY_PIN   GPIO_NUM_8
#define EPAPER_WIDTH      200
#define EPAPER_HEIGHT     200
```

- [ ] **Step 2: Read the vendor driver end to end before writing anything**

Read all 420 lines of `custom_lcd_display.cc` and all 74 of `custom_lcd_display.h` at the vendor
path in Global Constraints. You are porting the SSD1681 command sequences, the LVGL flush callback,
and the full/partial refresh paths. The command constants and LUT tables are hardware truth —
transcribe them exactly. The class structure is not: it must be adapted to Cadmus's base class.

Do not begin writing until you can name: which vendor method does the full refresh, which does the
partial refresh, and where the LVGL flush callback hands bytes to the panel.

- [ ] **Step 3: Write `epaper.h`**

Declare `struct EpaperSpiConfig` holding `cs`, `dc`, `rst`, `busy`, `mosi`, `sck` as `gpio_num_t`,
`spi_host_device_t spi_host`, and `int buffer_length`. Declare
`class EpaperDisplay : public LcdDisplay` with:

- the public constructor named in Interfaces
- `bool WaitUntilIdle(int timeout_ms)` — polls the BUSY line, returns false on timeout
- private: the SSD1681 command helpers, the LVGL flush callback (`static void LvglFlushCallback(lv_display_t*, const lv_area_t*, uint8_t*)`), the framebuffer pointer, and the partial-refresh counter

Call the protected base constructor as `LcdDisplay(nullptr, nullptr, width, height)` — this panel
has no `esp_lcd` panel handle, which is why the vendor also passed nulls.

- [ ] **Step 4: Write `epaper.cc` — driver and refresh policy**

Port the vendor's SPI init, reset sequence, SSD1681 init commands, window/cursor setters, LUT
loading, and both display paths. Then implement the refresh policy from the spec, which is **new
code, not in the vendor driver**:

```c
// Partial refresh leaves ghosting that accumulates; a periodic full refresh
// clears it. 30 is the spec's starting value and may need tuning on hardware.
static constexpr int kFullRefreshInterval = 30;
```

- full refresh on the first paint and every `kFullRefreshInterval` partial refreshes
- partial refresh otherwise
- **coalescing**: if a refresh is already in flight when a new one is requested, set a dirty flag
  and return rather than queueing; when the in-flight refresh completes and the flag is set, redraw
  once. Without this the panel runs permanently behind the conversation.

`buffer_length` is 5000 — that is exactly 200×200×1bit in bytes, not an arbitrary number.

- [ ] **Step 5: Wire the display into the board**

Add an `EpaperDisplay* display_` member, an `InitializeDisplay()` method building the
`EpaperSpiConfig` from the `config.h` macros, and call it **after** `InitializePowerRail()` (the
rail must be up first). Override:

```c
virtual Display* GetDisplay() override { return display_; }
```

- [ ] **Step 6: Replace Task 1's placeholder delay**

In the PWR long-press handler from Task 1, replace `vTaskDelay(pdMS_TO_TICKS(2000))` and its
"placeholder" comment with a real wait:

```c
display_->WaitUntilIdle(5000);
```

Keep a comment explaining why the wait exists: the shutdown screen must finish drawing before the
rails drop, or it freezes half-rendered.

- [ ] **Step 7: Build and verify**

Same procedure as Task 1 Step 6, writing to `/tmp/task2-build.log`. **Report the app image size and
headroom explicitly** — this task adds a driver and LVGL widgets, and the budget in Global
Constraints is the reason.

- [ ] **Step 8: Commit**

```bash
git add main/boards/cadmus/esp32-s3-pico-headless/
git commit -m "feat(boards): drive the 1.54-inch e-Paper panel through Display"
```

---

### Task 3: Status LED

The smallest task, and deliberately last: it depends on a hardware fact that must be checked on the physical device, and the spec requires it to degrade cleanly if the LED is absent.

**Files:**
- Modify: `main/boards/cadmus/esp32-s3-pico-headless/config.h`
- Modify: `main/boards/cadmus/esp32-s3-pico-headless/esp32-s3-pico-headless.cc`

**Interfaces:**
- Consumes: nothing from Tasks 1-2.
- Produces: a `GetLed()` override on the board.

**Hardware uncertainty, stated plainly:** the 1.54G variant's `led_bsp.h` defines a green LED on
GPIO3 with `LED_ON 0` (active low) and no red LED. The black-and-white variant's repository ships
no `led_bsp`, and neither vendor board's `config.h` declares one. **GPIO3 driving a LED on this
board is unverified.** Implement it; the controller confirms on hardware. If it drives nothing, the
controller removes the override and the board falls back to `Board::GetLed()` returning `NoLed`.

- [ ] **Step 1: Add the macro to `config.h`**

```c
// Green LED, active low. Present on the 1.54G variant; unverified on this one.
#define BUILTIN_LED_GPIO GPIO_NUM_3
```

- [ ] **Step 2: Read how `GpioLed` maps state**

Read `main/led/gpio_led.h` and `GpioLed::OnStateChanged()` at `main/led/gpio_led.cc:207`. It already
maps every device state to a brightness or blink pattern — fast blink while starting, slow blink
while configuring Wi-Fi, dim when idle, fade tracking voice while listening, bright while speaking.
**Write no state-mapping code.** If you find yourself adding a `switch` on device state, stop: that
switch already exists and duplicating it is the defect this step exists to prevent.

Note the constructor `GpioLed(gpio_num_t gpio, int output_invert)` — `output_invert` is how the
active-low wiring is handled.

- [ ] **Step 3: Override `GetLed()`**

```c
virtual Led* GetLed() override {
    static GpioLed led(BUILTIN_LED_GPIO, 1);
    return &led;
}
```

Include `led/gpio_led.h`. The `1` is `output_invert` for active-low wiring; without it the LED
reads inverted — lit when it should be dark.

- [ ] **Step 4: Build and verify**

Same procedure as Task 1 Step 6, writing to `/tmp/task3-build.log`. Report app size and headroom.

- [ ] **Step 5: Commit**

```bash
git add main/boards/cadmus/esp32-s3-pico-headless/
git commit -m "feat(boards): report device state on the green status LED"
```

---

## Self-review

**Spec coverage.** Power control and the battery latch → Task 1. Shutdown sequence → Task 1 Step 5,
refined in Task 2 Step 6. `EpaperDisplay` and the refresh policy → Task 2. Status LED and its
degradation path → Task 3. State mapping table → satisfied by `GpioLed::OnStateChanged()` (Task 3
Step 2) and by the application's existing `Display` calls, which Task 2 makes visible; no new code,
which is why no task implements the table directly. Battery test and the other hardware checks →
controller-owned, listed in the spec's Verification section, out of scope for implementers who must
not flash.

**Placeholder scan.** The only "placeholder" is Task 1 Step 5's `vTaskDelay`, which is deliberate,
labelled, and removed by Task 2 Step 6. No TBDs, no "handle errors appropriately", no "similar to
Task N".

**Type consistency.** `PowerRail`'s six method names are identical in Task 1's Interfaces block,
Step 3's code, and Task 1 Step 4/5's call sites. `EpaperDisplay::WaitUntilIdle(int)` is declared in
Task 2 Step 3 and called in Task 2 Step 6 with the same signature. `GpioLed(gpio, output_invert)`
matches `main/led/gpio_led.h:16`. `LcdDisplay(nullptr, nullptr, width, height)` matches the
protected constructor at `main/display/lcd_display.h:42-43`.
