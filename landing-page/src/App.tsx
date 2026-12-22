import { Suspense, lazy, useEffect, useState } from "react";
import { MotionConfig } from "framer-motion";
import { Routes, Route } from "react-router-dom";
import { BandeauCookies } from "./components/BandeauCookies";
import { DemandeRapide } from "./components/DemandeRapide";
import { Loader } from "./components/Loader";
import { PreferencesCookies } from "./components/PreferencesCookies";
import { SmoothScroll } from "./components/SmoothScroll";
import { SuiviSections } from "./components/SuiviSections";
import { useLangue } from "./i18n";
import { prefersReducedMotion, ScrollTrigger } from "./lib/gsap";
import { lancerIntro } from "./lib/intro";
import { initialiserSuivi } from "./lib/suivi";
import { Footer } from "./sections/Footer";
import { Header } from "./sections/Header";
import { Hero } from "./sections/Hero";
import { Destination } from "./sections/Destination";
import { Methode } from "./sections/Methode";
import { Pourquoi } from "./sections/Pourquoi";
import { Packs } from "./sections/Packs";
import { Temoignages } from "./sections/Temoignages";
import { Faq } from "./sections/Faq";
import { Cta } from "./sections/Cta";

const BlogPage = lazy(() => import("./pages/BlogPage").then((m) => ({ default: m.BlogPage })));
const ContactPage = lazy(() =>
  import("./pages/ContactPage").then((m) => ({ default: m.ContactPage })),
);
const ConditionsPage = lazy(() =>
  import("./pages/ConditionsPage").then((m) => ({ default: m.ConditionsPage })),
);
const ConfidentialitePage = lazy(() =>
  import("./pages/ConfidentialitePage").then((m) => ({ default: m.ConfidentialitePage })),
);
const CookiesPage = lazy(() =>
  import("./pages/CookiesPage").then((m) => ({ default: m.CookiesPage })),
);
const SecuritePage = lazy(() =>
  import("./pages/SecuritePage").then((m) => ({ default: m.SecuritePage })),
);
const NotFoundPage = lazy(() =>
  import("./pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);
const ServerErrorPage = lazy(() =>
  import("./pages/ServerErrorPage").then((m) => ({ default: m.ServerErrorPage })),
);

export function App() {
  const { langue, t } = useLangue();
  const [intro, setIntro] = useState<"attente" | "vol" | "fini">(() => {
    const mobileViewport = window.matchMedia("(max-width: 767px)").matches;
    // Accueil seulement : un visiteur venu lire le contact ou les conditions n'attend pas.
    const accueil = window.location.pathname === "/";
    if (accueil && !prefersReducedMotion() && !mobileViewport) return "attente";
    lancerIntro();
    return "fini";
  });

  useEffect(() => {
    if (intro === "fini") document.getElementById("eiden-seo")?.remove();
  }, [intro]);

  useEffect(() => {
    const classe = "intro-en-cours";
    if (intro === "fini") document.documentElement.classList.remove(classe);
    else document.documentElement.classList.add(classe);
    return () => document.documentElement.classList.remove(classe);
  }, [intro]);

  useEffect(() => {
    initialiserSuivi();
  }, []);

  const [montrerScrollTop, setMontrerScrollTop] = useState(false);
  useEffect(() => {
    const montrer = () => setMontrerScrollTop(window.scrollY > 600);
    window.addEventListener("scroll", montrer);
    montrer();
    return () => window.removeEventListener("scroll", montrer);
  }, [intro]);

  return (
    <MotionConfig reducedMotion="user">
      <SmoothScroll>
        {intro !== "fini" && (
          <Loader onReady={() => setIntro("vol")} onDone={() => setIntro("fini")} />
        )}
        <DemandeRapide>
          <a
            href="#contenu"
            className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-[80] focus:rounded-xl focus:bg-ink focus:px-4 focus:text-[14px] focus:font-bold focus:text-white"
          >
            {t.allerContenu}
          </a>
          <Header />
          {/* Plein écran : le pied de page ne doit pas apparaître puis descendre (CLS). */}
          <Suspense fallback={<div className="min-h-svh" />}>
            <Routes>
              <Route
                path="/"
                element={
                  <main
                    key={langue}
                    id="contenu"
                    className="filigrane-rond relative overflow-x-clip"
                  >
                    <SuiviSections />
                    <Hero />
                    <Destination />
                    <Methode />
                    <Pourquoi />
                    <Packs />
                    <Temoignages />
                    <Faq />
                    <Cta />
                  </main>
                }
              />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/conditions" element={<ConditionsPage />} />
              <Route path="/confidentialite" element={<ConfidentialitePage />} />
              <Route path="/cookies" element={<CookiesPage />} />
              <Route path="/securite" element={<SecuritePage />} />
              <Route path="/500" element={<ServerErrorPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          <Footer />
        </DemandeRapide>
        {intro === "fini" && <BandeauCookies />}
        <PreferencesCookies />
      </SmoothScroll>
    </MotionConfig>
  );
}
