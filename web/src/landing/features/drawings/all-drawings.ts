import { noConnection } from './no-connection.ts';
import { ownFiles } from './own-files.ts';
import type { FeatureDrawing } from './pen.ts';
import { phoneKinds } from './phone-kinds.ts';
import { savedMoments } from './saved-moments.ts';
import { screenSizes } from './screen-sizes.ts';
import { turningCar } from './turning-car.ts';

export const DRAWINGS: Record<string, FeatureDrawing> = {
  saves: savedMoments,
  size: screenSizes,
  solid: turningCar,
  phones: phoneKinds,
  files: ownFiles,
  offline: noConnection,
};
