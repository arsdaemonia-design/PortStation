import { useEffect, useRef, useState, useCallback } from 'react';

export type PadAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'back'
  | 'action_x'
  | 'action_y'
  | 'lb'
  | 'rb'
  | 'lt'
  | 'rt'
  | 'menu'
  | 'view'
  | 'help';

export interface GamepadState {
  connected: boolean;
  activated: boolean;
  gamepadName: string | null;
  padIndex: number | null;
}

interface UseGamepadNavigationOptions {
  enabled?: boolean;
  isGameRunning?: boolean;
  onAction: (action: PadAction) => void;
}

export function useGamepadNavigation({
  enabled = true,
  isGameRunning = false,
  onAction,
}: UseGamepadNavigationOptions) {
  const [padState, setPadState] = useState<GamepadState>({
    connected: false,
    activated: false,
    gamepadName: null,
    padIndex: null,
  });

  // Reference to avoid stale closures in requestAnimationFrame loop
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const isGameRunningRef = useRef(isGameRunning);
  isGameRunningRef.current = isGameRunning;

  // Another window has the keyboard, so the controller is meant for it too.
  const blurredRef = useRef(false);
  // Buttons still held after a pause (such as the ones that closed a game) must not act here.
  const waitReleaseRef = useRef(false);
  useEffect(() => {
    const onBlur = () => {
      blurredRef.current = true;
    };
    const onFocus = () => {
      blurredRef.current = false;
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  useEffect(() => {
    // The system may not give the focus back when a game closes; the controller must still work.
    if (!isGameRunning) blurredRef.current = false;
  }, [isGameRunning]);

  // Previous raw inputs for rising-edge detection
  const prevInputsRef = useRef<Record<PadAction, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
    confirm: false,
    back: false,
    action_x: false,
    action_y: false,
    lb: false,
    rb: false,
    lt: false,
    rt: false,
    menu: false,
    view: false,
    help: false,
  });

  // Sustained press timing for repeat rates (directional only)
  const repeatTimersRef = useRef<{
    action: PadAction | null;
    startTime: number;
    lastRepeatTime: number;
    isRepeating: boolean;
  }>({
    action: null,
    startTime: 0,
    lastRepeatTime: 0,
    isRepeating: false,
  });

  // Active gamepad index
  const activePadIndexRef = useRef<number | null>(null);
  const activatedRef = useRef<boolean>(false);
  const animFrameIdRef = useRef<number | null>(null);

  // Read standard gamepad
  const readGamepad = useCallback((pad: Gamepad) => {
    const isPressed = (index: number) => Boolean(pad.buttons[index]?.pressed);
    const axisX = pad.axes[0] ?? 0;
    const axisY = pad.axes[1] ?? 0;

    const deadzone = 0.25;
    // A held direction is released later than it is pressed, so a shaky stick does not repeat it.
    const held = prevInputsRef.current;
    const thresh = held.up || held.down || held.left || held.right ? 0.35 : 0.5;

    const filteredX = Math.abs(axisX) > deadzone ? axisX : 0;
    const filteredY = Math.abs(axisY) > deadzone ? axisY : 0;

    // Filter dominant axis to prevent diagonal ambiguity
    let stickUp = false;
    let stickDown = false;
    let stickLeft = false;
    let stickRight = false;

    const absX = Math.abs(filteredX);
    const absY = Math.abs(filteredY);

    if (absX > thresh || absY > thresh) {
      // Only one direction at a time; a tilted stick keeps the one it already had.
      const keepsRow = held.left || held.right ? absX * 1.4 >= absY : absX > absY * (held.up || held.down ? 1.4 : 1);
      if (keepsRow) {
        if (filteredX > thresh) stickRight = true;
        else if (filteredX < -thresh) stickLeft = true;
      } else {
        if (filteredY > thresh) stickDown = true;
        else if (filteredY < -thresh) stickUp = true;
      }
    }

    // In the standard layout axes 2 and 3 are the right stick, not triggers.
    const raw = pad.mapping !== 'standard';
    const hatX = raw ? pad.axes[6] ?? 0 : 0;
    const hatY = raw ? pad.axes[7] ?? 0 : 0;

    const current: Record<PadAction, boolean> = {
      up: isPressed(12) || stickUp || hatY < -0.5,
      down: isPressed(13) || stickDown || hatY > 0.5,
      left: isPressed(14) || stickLeft || hatX < -0.5,
      right: isPressed(15) || stickRight || hatX > 0.5,
      confirm: isPressed(0), // South button (A / Cross)
      back: isPressed(1),    // East button (B / Circle)
      action_x: isPressed(2),// West button (X / Square)
      action_y: isPressed(3),// North button (Y / Triangle)
      lb: isPressed(4),      // LB / L1
      rb: isPressed(5),      // RB / R1
      lt: isPressed(6) || (raw && (pad.axes[2] ?? -1) > 0.5), // LT
      rt: isPressed(7) || (raw && (pad.axes[5] ?? -1) > 0.5), // RT
      menu: isPressed(9),    // Start / Options / Menu
      view: isPressed(8),    // View / Select / Share
      // Without the standard layout this number may be any button.
      help: !raw && isPressed(11), // Right stick (R3)
    };

    return current;
  }, []);

  // Central polling loop
  useEffect(() => {
    let isRunning = true;

    const pollLoop = () => {
      if (!isRunning) return;

      // 1. If PortStation disabled, game running, or document hidden, sleep loop.
      // Note: Do NOT gate on document.hasFocus() because on Android WebView and
      // Linux WebKitGTK, hasFocus() is false at startup until a touch/mouse click,
      // which would block gamepad navigation on initial launch.
      if (
        !enabledRef.current ||
        isGameRunningRef.current ||
        blurredRef.current ||
        typeof document === 'undefined' ||
        document.visibilityState === 'hidden'
      ) {
        waitReleaseRef.current = true;
        animFrameIdRef.current = requestAnimationFrame(pollLoop);
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.getGamepads) {
        animFrameIdRef.current = requestAnimationFrame(pollLoop);
        return;
      }

      const gamepads = navigator.getGamepads();
      if (!gamepads) {
        animFrameIdRef.current = requestAnimationFrame(pollLoop);
        return;
      }

      // 2. Select or maintain active gamepad
      const connected = Array.from(gamepads).filter((pad): pad is Gamepad => !!pad?.connected);
      const standard = connected.filter((pad) => pad.mapping === 'standard');
      const pads = standard.length ? standard : connected;
      const inUse = (pad: Gamepad) =>
        pad.buttons.some((button) => button.pressed) ||
        (pad.mapping === 'standard' && (Math.abs(pad.axes[0] ?? 0) > 0.5 || Math.abs(pad.axes[1] ?? 0) > 0.5));
      // With several controllers, the one being used is in charge.
      let activePad = pads.find((pad) => pad.index === activePadIndexRef.current) ?? null;
      if (!activePad || !inUse(activePad)) activePad = pads.find(inUse) ?? activePad ?? pads[0] ?? null;
      if (activePad) activePadIndexRef.current = activePad.index;

      if (!activePad) {
        if (activePadIndexRef.current !== null) {
          activePadIndexRef.current = null;
          activatedRef.current = false;
          setPadState({
            connected: false,
            activated: false,
            gamepadName: null,
            padIndex: null,
          });
        }
        animFrameIdRef.current = requestAnimationFrame(pollLoop);
        return;
      }

      // Check if user has interacted with pad (activation requirement)
      const currentInputs = readGamepad(activePad);
      const anyInputActive = Object.values(currentInputs).some(Boolean);
      if (waitReleaseRef.current) {
        waitReleaseRef.current = anyInputActive;
        prevInputsRef.current = currentInputs;
        repeatTimersRef.current.action = null;
        animFrameIdRef.current = requestAnimationFrame(pollLoop);
        return;
      }

      if (!activatedRef.current) {
        if (anyInputActive) {
          activatedRef.current = true;
          setPadState({
            connected: true,
            activated: true,
            gamepadName: activePad.id || 'Mando Estándar',
            padIndex: activePad.index,
          });
        } else {
          // Connected but waiting for initial press
          setPadState((prev) => {
            if (prev.connected && !prev.activated) return prev;
            return {
              connected: true,
              activated: false,
              gamepadName: activePad?.id || 'Mando Detectado',
              padIndex: activePad?.index ?? null,
            };
          });
          animFrameIdRef.current = requestAnimationFrame(pollLoop);
          return;
        }
      }

      const prevInputs = prevInputsRef.current;
      const now = performance.now();

      // Directional actions eligible for sustained repeat
      const directionalActions: PadAction[] = ['up', 'down', 'left', 'right'];

      // 3. Process edge detections (rising-edge)
      (Object.keys(currentInputs) as PadAction[]).forEach((action) => {
        const isCurrentlyPressed = currentInputs[action];
        const wasPressed = prevInputs[action];

        if (isCurrentlyPressed && !wasPressed) {
          // Rising edge! Trigger action immediately
          onActionRef.current(action);

          if (directionalActions.includes(action)) {
            repeatTimersRef.current = {
              action,
              startTime: now,
              lastRepeatTime: now,
              isRepeating: false,
            };
          }
        }
      });

      // 4. Handle sustained directional repeat (Initial delay: 350ms, Repeat interval: 110ms)
      const activeRepeat = repeatTimersRef.current;
      if (activeRepeat.action && currentInputs[activeRepeat.action]) {
        const INITIAL_DELAY = 350;
        const REPEAT_INTERVAL = 110;

        if (!activeRepeat.isRepeating) {
          if (now - activeRepeat.startTime >= INITIAL_DELAY) {
            activeRepeat.isRepeating = true;
            activeRepeat.lastRepeatTime = now;
            onActionRef.current(activeRepeat.action);
          }
        } else {
          if (now - activeRepeat.lastRepeatTime >= REPEAT_INTERVAL) {
            activeRepeat.lastRepeatTime = now;
            onActionRef.current(activeRepeat.action);
          }
        }
      } else {
        repeatTimersRef.current.action = null;
      }

      // Update previous inputs for next frame
      prevInputsRef.current = currentInputs;

      animFrameIdRef.current = requestAnimationFrame(pollLoop);
    };

    animFrameIdRef.current = requestAnimationFrame(pollLoop);

    return () => {
      isRunning = false;
      if (animFrameIdRef.current !== null) {
        cancelAnimationFrame(animFrameIdRef.current);
      }
    };
  }, [readGamepad]);

  // Listen to standard connection events
  useEffect(() => {
    const handleConnect = (e: GamepadEvent) => {
      // A second controller, such as the virtual one of PAD+, does not interrupt the first.
      if (activatedRef.current) return;
      activePadIndexRef.current = e.gamepad.index;
      setPadState({
        connected: true,
        activated: false, // Wait for first press to confirm user intent
        gamepadName: e.gamepad.id || 'Mando Conectado',
        padIndex: e.gamepad.index,
      });
    };

    const handleDisconnect = (e: GamepadEvent) => {
      if (activePadIndexRef.current === e.gamepad.index) {
        activePadIndexRef.current = null;
        activatedRef.current = false;
        setPadState({
          connected: false,
          activated: false,
          gamepadName: null,
          padIndex: null,
        });
      }
    };

    window.addEventListener('gamepadconnected', handleConnect);
    window.addEventListener('gamepaddisconnected', handleDisconnect);

    return () => {
      window.removeEventListener('gamepadconnected', handleConnect);
      window.removeEventListener('gamepaddisconnected', handleDisconnect);
    };
  }, []);

  return padState;
}
