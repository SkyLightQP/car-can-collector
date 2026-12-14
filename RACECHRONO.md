# RaceChrono setup

The ESP32 firmware acts as a RaceChrono DIY Bluetooth LE CAN-Bus device. This document lists how to add it to RaceChrono and which CAN-Bus channels to configure for this car.

## Adding the device

1. Start the car, or make sure there is CAN traffic. The ESP32 turns BLE off in light sleep, so it is not discoverable while the car is off.
2. In RaceChrono, go to **Settings > Add other device > RaceChrono DIY**.
3. Choose **Bluetooth LE** as the connection and **CAN-Bus** as the API.
4. Select **`ESP32-CAN-LOGGER`**.
5. A **CAN-Bus channels** section appears in the vehicle profile. Add the channels below there.

- Custom CAN-Bus channels with typed equations need RaceChrono Pro.
- RaceChrono has no way to import a channel list. Each channel is entered by hand once per vehicle profile.
- The firmware only handles standard 11-bit IDs (`0x000` to `0x7FF`). Filters for extended IDs are ignored.

## Channels

- PIDs are decimal. The hex ID is in parentheses.
- `raw` is the CAN payload. `bitsToUintLe(raw, startBit, length)` uses the same bit numbering as a DBC Intel (little-endian) start bit, so the DBC start bit and length go in unchanged.
- Equations output RaceChrono internal units, not display units.

| Channel (identifier) | PID | Equation | Unit |
| --- | --- | --- | --- |
| Engine RPM (`rpm`) | 790 (0x316) | `bitsToUintLe(raw, 16, 16) * 0.25` | rpm |
| Speed (`speed`) | 1265 (0x4F1) | `bitsToUintLe(raw, 8, 9) * 0.5 / 3.6` | m/s |
| Coolant temperature (`coolant_temp`) | 809 (0x329) | `bitsToUintLe(raw, 8, 8) * 0.75 - 48` | °C |
| Accelerator position (`accelerator_pos`) | 809 (0x329) | `bitsToUintLe(raw, 48, 8) * 0.3906` | % |
| Brake position | 809 (0x329) | `if(bitsToUintLe(raw, 32, 2) == 2, 100, 0)` | % |
| Brake pressure (`brake_pressure`) | 544 (0x220) | `bitsToUintLe(raw, 26, 12) * 10` | kPa |
| Steering angle (`steering_angle`) | 688 (0x2B0) | `bytesToIntLe(raw, 0, 2) * 0.1` | deg |
| Wheel speed FL (`wheel_speed_fl`) | 902 (0x386) | `bitsToUintLe(raw, 0, 14) * 0.03125 / 3.6` | m/s |
| Wheel speed FR (`wheel_speed_fr`) | 902 (0x386) | `bitsToUintLe(raw, 16, 14) * 0.03125 / 3.6` | m/s |
| Wheel speed RL (`wheel_speed_rl`) | 902 (0x386) | `bitsToUintLe(raw, 32, 14) * 0.03125 / 3.6` | m/s |
| Wheel speed RR (`wheel_speed_rr`) | 902 (0x386) | `bitsToUintLe(raw, 48, 14) * 0.03125 / 3.6` | m/s |
| Lateral acceleration (`lateral_acc`) | 544 (0x220) | `bitsToUintLe(raw, 0, 11) * 0.01 - 10.23` | m/s² |
| Longitudinal acceleration (`longitudinal_acc`) | 544 (0x220) | `bitsToUintLe(raw, 13, 11) * 0.01 - 10.23` | m/s² |
| Tyre pressure FL (`tyre_pressure_fl`) | 1427 (0x593) | `if(C == 255, NaN, C * 6.895)` | kPa |
| Tyre pressure FR (`tyre_pressure_fr`) | 1427 (0x593) | `if(D == 255, NaN, D * 6.895)` | kPa |
| Tyre pressure RL (`tyre_pressure_rl`) | 1427 (0x593) | `if(E == 255, NaN, E * 6.895)` | kPa |
| Tyre pressure RR (`tyre_pressure_rr`) | 1427 (0x593) | `if(F == 255, NaN, F * 6.895)` | kPa |

### Signal sources

| Status | Channels |
| --- | --- |
| Decoded by the collector server (`can-decode.service.ts`) | RPM, speed, coolant temperature, accelerator position, brake position, brake pressure, steering angle, tyre pressure |
| Present in captures, not decoded by the server | Wheel speeds, lateral and longitudinal acceleration |
| Not available on this car | Engine oil temperature (`0x492` EMS19 is never sent) |

- Speed uses `0x4F1` (CLU11, 0.5 km/h steps) instead of the 1 km/h `VS` signal in `0x316`.
- Brake position is on/off only. `BRAKE_ACT` is `2` while the pedal is pressed.
- Tyre pressure sensors report `0xFF` when no reading is available. The equation returns `NaN`, which RaceChrono does not draw.
