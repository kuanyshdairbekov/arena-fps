// What the client's parts share besides what they import from each other.
//
// shared: variables that more than one part changes. Each is set up by the part it belongs to:
//   player.js: mouseDown, aiming, scoreboardOpen, playing, semiLatch
//   ui.js: teamMode, pickedMap
//   scene.js: shadowTick, composer, farShadows (world.js sets it again when late scenery has loaded)
//   remotes.js: drawOffset, clockOffset, teamScore, timeLeft, endShown
//   effects.js: rocketToken, shake, nadeToken
//   feedback.js: hitTimer, zoneTimer, spreadNow, gapShown, firstBlood
//   net.js: myName, lastSnap
//   weapons.js: nadeKeyHeld, mouseAt
export const shared = {};

// late: functions and objects of parts that load later, for the parts that load before them.
// A part may only import from parts loaded earlier, so the way back goes through here:
//   net.js: hangUp, sendMsg
//   weapons.js: switchTo, showEndScreen, hideEndScreen, nadeLaunch
//   input.js: showMenu
//   hud.js: radar
export const late = {};
