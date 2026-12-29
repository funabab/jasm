import { addressParts } from './parts/addresses.ts';
import { controllerAloneParts } from './parts/controller-alone.ts';
import { controllerParts } from './parts/controller.ts';
import { controlsParts } from './parts/controls.ts';
import { docsParts } from './parts/docs.ts';
import { errorParts } from './parts/errors.ts';
import { gameListParts } from './parts/game-list.ts';
import { hurryParts } from './parts/hurry.ts';
import { landingParts } from './parts/landing.ts';
import { languageParts } from './parts/languages.ts';
import { libraryParts } from './parts/library.ts';
import { newVersionParts } from './parts/new-version.ts';
import { offlineParts } from './parts/offline.ts';
import { ownFileParts } from './parts/own-files.ts';
import { phoneParts } from './parts/phone.ts';
import { sidewaysParts } from './parts/sideways.ts';
import { soundParts } from './parts/sound.ts';
import { storageParts } from './parts/storage.ts';
import { typingParts } from './parts/typing.ts';
import { upscalerParts } from './parts/upscalers.ts';
import { playParts } from './runner.ts';

const { hasFailures } = await playParts([
  ...landingParts,
  ...docsParts,
  ...libraryParts,
  ...gameListParts,
  ...languageParts,
  ...addressParts,
  ...sidewaysParts,
  ...phoneParts,
  ...soundParts,
  ...controlsParts,
  ...ownFileParts,
  ...storageParts,
  ...controllerParts,
  ...controllerAloneParts,
  ...typingParts,
  ...errorParts,
  ...hurryParts,
  ...newVersionParts,
  ...offlineParts,
  ...upscalerParts,
]);
process.exit(hasFailures ? 1 : 0);
