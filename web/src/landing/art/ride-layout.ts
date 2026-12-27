// Written by tools/website/art/ride.py.
export const RIDE_LAYOUT = {
  pieces: {
    wall: [0, 0, 183, 343],
    rider: [0, 343, 188, 251],
    board: [0, 594, 90, 151],
    palm: [0, 745, 184, 184],
    palm2: [0, 929, 132, 129],
    lamp: [0, 1058, 73, 210],
    town: [0, 1268, 461, 85],
    verge: [0, 1353, 112, 26],
  },
  panelSize: [84, 95],
  panelInBoard: [4, 13],
  height: 262,
  seaTop: 150,
  roadTop: 204,
  boardSink: 12,
  moon: [104, 46],
  lampTop: 40,
  wallFromSeat: [-104, 0],
  riderFromSeat: [-70, 52],
} as const;
