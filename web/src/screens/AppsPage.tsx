import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';

const REL = 'https://github.com/polursrilashminarayana/sln-erp/releases/download/apps';
const SHOP = `${location.origin}${import.meta.env.BASE_URL}shop.html`;
type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export default function AppsPage() {
  const { t } = useSession();
  const [evt, setEvt] = useState<BIP | null>(null);
  const [installed, setInstalled] = useState(matchMedia('(display-mode: standalone)').matches);
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); setEvt(e as BIP); };
    const done = () => setInstalled(true);
    addEventListener('beforeinstallprompt', on); addEventListener('appinstalled', done);
    return () => { removeEventListener('beforeinstallprompt', on); removeEventListener('appinstalled', done); };
  }, []);
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isWindows = /Windows/i.test(navigator.userAgent);

  return (
    <section className="apps-page">
      <h1>{t('apps')}</h1>
      <p className="muted">{t('appsIntro')}</p>

      <div className="app-cards">
        <div className={`card app-card ${!isAndroid ? 'best' : ''}`}>
          <h3>🖥 {t('appInstallChrome')}</h3>
          <p className="small">{t('appInstallChromeHelp')}</p>
          {installed ? <p className="ok-text">✓ {t('appInstalledHere')}</p>
            : evt ? <button className="btn primary" onClick={async () => { await evt.prompt(); setEvt(null); }}>⬇ {t('installThisApp')}</button>
            : <p className="small muted">{t('appInstallManual')}</p>}
          <p className="small muted">{t('appOffline')}</p>
        </div>

        <div className={`card app-card ${isWindows ? 'best' : ''}`}>
          <h3>🪟 {t('appWindows')}</h3>
          <p className="small">{t('appWindowsHelp')}</p>
          <a className="btn" href={`${REL}/SLN-ERP-Windows-Setup.exe`}>⬇ SLN-ERP-Windows-Setup.exe</a>
          <p className="small"><a href={`${REL}/SLN-ERP-Windows.msi`}>{t('appMsi')}</a></p>
          <p className="small muted">{t('appWindowsWarn')}</p>
        </div>

        <div className={`card app-card ${isAndroid ? 'best' : ''}`}>
          <h3>📱 {t('appAndroid')}</h3>
          <p className="small">{t('appAndroidHelp')}</p>
          <a className="btn" href={`${REL}/SLN-ERP-Android.apk`}>⬇ SLN-ERP-Android.apk</a>
          <p className="small muted">{t('appAndroidWarn')}</p>
        </div>

        <div className="card app-card">
          <h3>🛍 {t('appShop')}</h3>
          <p className="small">{t('appShopHelp')}</p>
          <a className="btn ghost" href={SHOP} target="_blank" rel="noreferrer">{t('openWebsite')}</a>
        </div>
      </div>
    </section>
  );
}
