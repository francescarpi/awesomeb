import log from 'electron-log';

const scopeLog = log.scope('SystemLocation');

const CORE_LOCATION = '/System/Library/Frameworks/CoreLocation.framework/CoreLocation';
const FOUNDATION = '/System/Library/Frameworks/Foundation.framework/Foundation';
const USAGE_DESCRIPTION_KEY = 'NSLocationWhenInUseUsageDescription';
const NOT_DETERMINED = 0;
const AUTHORIZED_STATUSES = [3, 4];
const POLL_INTERVAL_MS = 500;
const MAX_WAIT_MS = 60_000;

interface ILocationManager {
  authorizationStatus(): unknown;
  requestWhenInUseAuthorization(): unknown;
}

let manager: ILocationManager | null | undefined;
let pending: Promise<boolean> | null = null;

async function getManager(): Promise<ILocationManager | null> {
  if (manager === undefined) {
    const { NobjcLibrary } = await import('objc-js');
    const foundation = new NobjcLibrary(FOUNDATION);
    const usageDescription = foundation.NSBundle.mainBundle().objectForInfoDictionaryKey$(
      foundation.NSString.stringWithUTF8String$(USAGE_DESCRIPTION_KEY),
    );

    if (usageDescription == null) {
      scopeLog.warn(
        `${USAGE_DESCRIPTION_KEY} is missing from Info.plist; macOS will not share the location`,
      );
      manager = null;
    } else {
      manager = new NobjcLibrary(
        CORE_LOCATION,
      ).CLLocationManager.alloc().init() as ILocationManager;
    }
  }
  return manager;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestAccess(): Promise<boolean> {
  const locationManager = await getManager();
  if (!locationManager) {
    return false;
  }

  const status = () => Number(locationManager.authorizationStatus());

  if (status() === NOT_DETERMINED) {
    scopeLog.info('Requesting macOS location access');
    locationManager.requestWhenInUseAuthorization();
    const deadline = Date.now() + MAX_WAIT_MS;
    while (status() === NOT_DETERMINED && Date.now() < deadline) {
      await wait(POLL_INTERVAL_MS);
    }
  }

  const finalStatus = status();
  if (AUTHORIZED_STATUSES.includes(finalStatus)) {
    scopeLog.info(`macOS location access is granted (status ${finalStatus})`);
    return true;
  }

  scopeLog.warn(`macOS location access is not granted (status ${finalStatus}); denying the page`);
  return false;
}

export function ensureSystemLocationAccess(): Promise<boolean> {
  if (process.platform !== 'darwin') {
    return Promise.resolve(true);
  }

  pending ??= requestAccess()
    .catch((error) => {
      scopeLog.error('Could not request macOS location access', error);
      return true;
    })
    .finally(() => {
      pending = null;
    });

  return pending;
}

export function withSystemLocationAccess(
  callback: (granted: boolean) => void,
): (granted: boolean) => void {
  return (granted) => {
    if (!granted) {
      callback(false);
      return;
    }
    void ensureSystemLocationAccess().then(callback);
  };
}
