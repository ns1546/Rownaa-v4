const fs = require('fs');
const path = require('path');
const vm = require('vm');

describe('Portal Black & White Theme System & Zero-Invisible-Text Guard', () => {
  const rootDir = path.join(__dirname, '..');

  test('all portals include portal-bw-theme.css and portal-theme.js', () => {
    const portals = ['customer-panel.html', 'owner-panel.html', 'admin-panel.html', 'driver-panel.html'];
    portals.forEach((file) => {
      const html = fs.readFileSync(path.join(rootDir, file), 'utf8');
      expect(html).toContain('css/portal-bw-theme.css?v=4');
      expect(html).toContain('js/portal-theme.js?v=4');
      expect(html).not.toContain('truncated for diff preview');
      expect(html.trim().endsWith('</html>')).toBe(true);
    });
  });

  test('portal-bw-theme.css has balanced braces and explicit White Mode token overrides', () => {
    const css = fs.readFileSync(path.join(rootDir, 'css/portal-bw-theme.css'), 'utf8');
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    expect(opens).toBeGreaterThan(20);
    expect(opens).toBe(closes);
    expect(css).toContain('html[data-theme="light"]');
    expect(css).toContain('body.corbel-admin');
    expect(css).toContain('.gb-svc-tile');
    expect(css).toContain('#btn-admin-notif-bell');
  });

  test('portal-theme.js compiles cleanly and exposes applyRownaaTheme / toggleRownaaTheme', () => {
    const code = fs.readFileSync(path.join(rootDir, 'js/portal-theme.js'), 'utf8');
    expect(() => new vm.Script(code, { filename: 'js/portal-theme.js' })).not.toThrow();
    expect(code).toContain('applyRownaaTheme');
    expect(code).toContain('toggleRownaaTheme');
    expect(code).toContain('contrastRatio');
    expect(code).toContain('data-rn-orig-color');
  });

  test('all portal HTML inline scripts compile cleanly with zero syntax errors', () => {
    const pages = ['admin-panel.html', 'customer-panel.html', 'owner-panel.html', 'driver-register.html', 'find-cars.html'];
    const re = /<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi;
    for (const file of pages) {
      const html = fs.readFileSync(path.join(rootDir, file), 'utf8');
      let m;
      while ((m = re.exec(html)) !== null) {
        expect(() => new vm.Script(m[1], { filename: file })).not.toThrow();
      }
    }
  });
});
