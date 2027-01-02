import "./Footer.scss";

export function Footer() {
  return (
    <footer class="site-footer">
      <nav class="site-footer__nav" aria-label="Site links">
        <a href="/privacy">Privacy and cookies</a>
        <a href="/guide">User guide</a>
        <a href="/developers">Developer guide</a>
        <a href="/docs">API docs</a>
      </nav>
    </footer>
  );
}
