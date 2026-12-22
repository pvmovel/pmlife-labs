// O Portal: uma página só, com landmarks, títulos em ordem e o link para pular ao conteúdo. A ordem das seções é a da
// conversa com quem chega do LinkedIn: o que é, o que já funciona, para quem, como é, quanto custa e como contratar.
import { CATALOG, LINKS } from './catalog';
import { useI18n } from './i18n/I18n';
import { CityIllustration, EditorIllustration, RoomIllustration } from './sections/Illustrations';
import { Plans } from './sections/Plans';
import { Simulator } from './sections/Simulator';

const WORKS = ['campus', 'tools', 'community', 'certificate'] as const;
const AUDIENCES = ['university', 'prep', 'corporate'] as const;

export function App() {
  const { t, language, setLanguage } = useI18n();
  return (
    <>
      <a className="skip" href="#main" data-testid="skip">
        {t('nav.skip')}
      </a>
      <header className="top">
        <span className="brand">PMLife</span>
        <nav aria-label={t('nav.label')}>
          <ul>
            <li><a href="#works">{t('nav.works')}</a></li>
            <li><a href="#audiences">{t('nav.audiences')}</a></li>
            <li><a href="#plans" data-testid="nav-plans">{t('nav.plans')}</a></li>
            <li><a href="#simulator">{t('nav.simulator')}</a></li>
          </ul>
        </nav>
        <button
          type="button"
          className="lang"
          data-testid="language"
          aria-label={t('nav.languageLabel')}
          onClick={() => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}
        >
          {t('nav.language')}
        </button>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-text">
          <p className="eyebrow">{t('hero.eyebrow')}</p>
          <h1 id="hero-title">{t('hero.title')}</h1>
          <p className="lead">{t('hero.lead')}</p>
          <div className="actions">
            <a className="button primary" href={LINKS.demo} data-testid="cta-demo">{t('hero.demo')}</a>
            <a className="button" href={LINKS.architecture}>{t('hero.architecture')}</a>
            <a className="button" href="#plans">{t('hero.plans')}</a>
          </div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <CityIllustration label="" />
          </div>
        </section>

        <section id="works" className="section" aria-labelledby="works-title">
          <h2 id="works-title">{t('works.title')}</h2>
          <p className="lead">{t('works.lead')}</p>
          <ul className="cards">
            {WORKS.map((id) => (
              <li key={id} className="card">
                <h3>{t(`works.${id}.title`)}</h3>
                <p>{t(`works.${id}.body`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="audiences" className="section" aria-labelledby="audiences-title">
          <h2 id="audiences-title">{t('audiences.title')}</h2>
          <ul className="cards three">
            {AUDIENCES.map((id) => (
              <li key={id} className="card">
                <h3>{t(`audiences.${id}.title`)}</h3>
                <p>{t(`audiences.${id}.body`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="section" aria-labelledby="screens-title">
          <h2 id="screens-title">{t('screens.title')}</h2>
          <ul className="screens">
            <li><figure><CityIllustration label={t('screens.city')} /><figcaption>{t('screens.city')}</figcaption></figure></li>
            <li><figure><RoomIllustration label={t('screens.room')} /><figcaption>{t('screens.room')}</figcaption></figure></li>
            <li><figure><EditorIllustration label={t('screens.editor')} /><figcaption>{t('screens.editor')}</figcaption></figure></li>
          </ul>
        </section>

        <Plans catalog={CATALOG} />
        <Simulator catalog={CATALOG} />

        <section className="section cta" aria-labelledby="cta-title">
          <h2 id="cta-title">{t('cta.title')}</h2>
          <p>{t('cta.body')}</p>
          <a className="button primary" href={LINKS.contact}>{t('cta.contact')}</a>
        </section>
      </main>
      <footer className="foot">
        <p>{t('footer')}</p>
      </footer>
    </>
  );
}
