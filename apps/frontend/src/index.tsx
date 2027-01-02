import { render } from "preact";
import {
  LocationProvider,
  Router,
  Route,
  hydrate,
  prerender as ssr,
} from "preact-iso";

import { Footer } from "./components/layout/Footer.jsx";
import { Header } from "./components/layout/Header.jsx";
import { SessionProvider } from "./components/session/SessionProvider.jsx";
import { ViewingBanner } from "./components/session/ViewingBanner.jsx";
import { Toaster } from "./components/shared/Toaster.jsx";
import { Admin } from "./pages/Admin/index.jsx";
import { ADMIN_SECTIONS } from "./pages/Admin/sections.js";
import { BotOwner } from "./pages/BotOwner/index.jsx";
import { OWNER_SECTIONS } from "./pages/BotOwner/sections.js";
import { CurrencyPage } from "./pages/Currency/index.jsx";
import { Dashboard } from "./pages/Dashboard/index.jsx";
import { Developers } from "./pages/Developers/index.jsx";
import { Docs } from "./pages/Docs/index.jsx";
import { Guide } from "./pages/Guide/index.jsx";
import { MyTransactions } from "./pages/MyTransactions/index.jsx";
import { NotFound } from "./pages/_404.jsx";
import { Privacy } from "./pages/Privacy/index.jsx";
import { TransactionPage } from "./pages/Transaction/index.jsx";
import { focusMainWhenFocusIsLost } from "./lib/focus.js";
import "@fontsource-variable/instrument-sans/standard.css";
import "@fontsource-variable/martian-mono/standard.css";
import "./style.scss";

const APP_ROUTES = /^\/(?!api(\/|$))/;

export function App() {
  return (
    <LocationProvider scope={APP_ROUTES}>
      <SessionProvider>
        <a class="skip-link" href="#main">
          Skip to content
        </a>
        <Header />
        <ViewingBanner />
        <main id="main" tabIndex={-1}>
          <Router onRouteChange={focusMainWhenFocusIsLost}>
            <Route path="/" component={Dashboard} />
            <Route path="/currency/:abbreviation" component={CurrencyPage} />
            <Route path="/transactions" component={MyTransactions} />
            <Route path="/transactions/:id" component={TransactionPage} />
            {/* No keys: a key per path resets the page, and what was typed, between its sections. */}
            {OWNER_SECTIONS.map(({ path }) => (
              <Route path={path} component={BotOwner} />
            ))}
            {ADMIN_SECTIONS.map(({ path }) => (
              <Route path={path} component={Admin} />
            ))}
            <Route path="/privacy" component={Privacy} />
            <Route path="/guide" component={Guide} />
            <Route path="/developers" component={Developers} />
            <Route path="/docs" component={Docs} />
            <Route default component={NotFound} />
          </Router>
        </main>
        <Footer />
        <Toaster />
      </SessionProvider>
    </LocationProvider>
  );
}

if (typeof window !== "undefined") {
  startApp(getAppRoot());
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function isPrerenderedForThisPage(root: HTMLElement): boolean {
  const prerenderedPath = root
    .querySelector("[data-prerendered-path]")
    ?.getAttribute("data-prerendered-path");

  return (
    prerenderedPath != null &&
    withoutTrailingSlash(prerenderedPath) ===
      withoutTrailingSlash(window.location.pathname)
  );
}

function startApp(root: HTMLElement): void {
  if (isPrerenderedForThisPage(root)) {
    hydrate(<App />, root);

    return;
  }

  root.replaceChildren();
  render(<App />, root);
}

function getAppRoot(): HTMLElement {
  const root = document.getElementById("app");
  if (root === null) {
    throw new Error('Missing root element with id "app"');
  }

  return root;
}

export async function prerender(data: object) {
  return await ssr(<App {...data} />);
}
