const env = require('../../config/env');

function esc(str) {
    return String(str ?? '').replace(/[&<>'"]/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
    }[ch] || ch));
}

function interpolate(str, vars = {}, { escapeValues = false } = {}) {
    return String(str ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
        const val = vars[key];
        if (val === undefined || val === null) return '';
        const text = String(val);
        return escapeValues ? esc(text) : text;
    });
}

function safeHref(url, fallback) {
    const raw = String(url || '').trim();
    if (!raw) return fallback;
    if (/^(https?:\/\/|\/[a-zA-Z0-9])/i.test(raw)) return raw;
    return fallback;
}

function getDefaultEmailTemplates() {
    const now = new Date().toISOString();
    return [
        {
            id: 'login_otp',
            name: 'Sign-In Security Code',
            category: 'transactional',
            designStyle: 'security_vault',
            subject: '{{code}} is your Rownaa Sign-In Code',
            preheader: 'Use your 6-digit login verification code inside the next 15 minutes.',
            badgeText: 'SIGN-IN VERIFICATION CODE',
            headline: 'CONFIRM YOUR SIGN-IN',
            subheadline: 'Hello {{firstName}}, here is your one-time access code for Rownaa Mobility.',
            bodyText: 'Enter this 6-digit verification code on the sign-in screen to unlock your dashboard safely. For your security, never share this code with anyone.',
            promoCode: '',
            ctaText: 'OPEN ROWNAA PORTAL',
            ctaUrl: '{{appUrl}}/login-sliding.html',
            heroImageUrl: '{{appUrl}}/assets/hero-cars-lineup.png',
            accentColor: '#d4ff00',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                footerTip: 'Triggered by a sign-in request for {{email}}. Ignore if you did not initiate this request.'
            }),
            updatedAt: now
        },
        {
            id: 'password_reset',
            name: 'Password Reset Verification',
            category: 'transactional',
            designStyle: 'security_vault',
            subject: 'Reset your Rownaa password — Code {{code}}',
            preheader: 'Use this 6-digit recovery code within 15 minutes to set a new password.',
            badgeText: 'PASSWORD RECOVERY VAULT',
            headline: 'RESET YOUR PASSWORD',
            subheadline: 'Hello {{firstName}}, we received a request to reset your password.',
            bodyText: 'Use the 6-digit recovery code below to choose a new password for your Rownaa Mobility account. Your existing sessions will stay protected.',
            promoCode: '',
            ctaText: 'COMPLETE PASSWORD RESET',
            ctaUrl: '{{appUrl}}/login-sliding.html',
            heroImageUrl: '{{appUrl}}/assets/real/toyota-prado.jpg',
            accentColor: '#38bdf8',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                footerTip: 'Code valid for 15 minutes. Contact {{supportEmail}} if you did not request a reset.'
            }),
            updatedAt: now
        },
        {
            id: 'welcome',
            name: 'First-Time Sign-In Welcome',
            category: 'lifecycle',
            designStyle: 'editorial_pastel',
            subject: 'Welcome to Rownaa Mobility, {{firstName}}! Your journey starts here',
            preheader: 'Airport transfers, intercity rides, hourly rentals & instant digital invoices.',
            badgeText: 'WELCOME ABOARD',
            headline: 'WELCOME TO ROWNAA',
            subheadline: 'First ride perk ready for {{firstName}} — verified cars, GPS tracking, zero surprises.',
            bodyText: 'Thank you for signing in with Rownaa Mobility! Whether you need a punctual Hazrat Shahjalal Airport pickup, a highway intercity cruiser, or an hourly city chauffeur, our verified fleet across 64 districts is ready 24/7.',
            promoCode: 'WELCOME10',
            ctaText: 'BOOK FIRST RIDE',
            ctaUrl: '{{appUrl}}/customer-panel.html',
            heroImageUrl: '{{appUrl}}/assets/hero-cars-lineup.png',
            accentColor: '#d4ff00',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                categories: [
                    { title: 'Airport Transfer ->', bg: '#5a91bd', txtColor: '#ffffff', imageUrl: '{{appUrl}}/assets/real/toyota-premio.jpg', href: '{{appUrl}}/find-cars.html?service=airport' },
                    { title: 'Intercity Travel ->', bg: '#fedfef', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-noah.jpg', href: '{{appUrl}}/find-cars.html?service=intercity' },
                    { title: 'Hourly Chauffeur ->', bg: '#dfd4fe', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-axio.jpg', href: '{{appUrl}}/find-cars.html?service=hourly' },
                    { title: 'Luxury & Corporate ->', bg: '#f6e070', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-prado.jpg', href: '{{appUrl}}/corporate.html' }
                ],
                spotlights: [
                    { tag: 'Popular Sedan', title: 'Toyota Premio Executive', oldPrice: '৳2,400', price: '৳2,000', imageUrl: '{{appUrl}}/assets/real/toyota-premio.jpg', href: '{{appUrl}}/checkout.html' },
                    { tag: 'Family MPV · 7 Seats', title: 'Toyota Noah / Voxy AC', oldPrice: '৳3,000', price: '৳2,500', imageUrl: '{{appUrl}}/assets/real/toyota-noah.jpg', href: '{{appUrl}}/checkout.html' }
                ]
            }),
            updatedAt: now
        },
        {
            id: 'recurring_promo',
            name: 'Periodic N-Day Retention Offer',
            category: 'marketing',
            designStyle: 'editorial_pastel',
            subject: 'Your Exclusive Rownaa Ride Offer is Waiting, {{firstName}}!',
            preheader: 'Unlock curated savings on Airport, Intercity & Chauffeur bookings across Bangladesh.',
            badgeText: 'MEMBER PRIVILEGE',
            headline: 'SAVE UP TO 20% THIS WEEK',
            subheadline: 'Handpicked routes & executive cars waiting for your next trip.',
            bodyText: 'Travel comfortably between Dhaka, Chattogram, Sylhet, and Cox\'s Bazar with verified chauffeurs, live map tracking, and transparent bKash, Nagad, or cash settlement.',
            promoCode: 'ROWNAA20',
            ctaText: 'EXPLORE RIDES',
            ctaUrl: '{{appUrl}}/find-cars.html',
            heroImageUrl: '{{appUrl}}/assets/real/toyota-prado.jpg',
            accentColor: '#ff74c7',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                categories: [
                    { title: 'Airport Pickups ->', bg: '#5a91bd', txtColor: '#ffffff', imageUrl: '{{appUrl}}/assets/real/toyota-axio.jpg', href: '{{appUrl}}/find-cars.html?service=airport' },
                    { title: 'Highway Intercity ->', bg: '#fedfef', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-hiace.jpg', href: '{{appUrl}}/find-cars.html?service=intercity' },
                    { title: 'City Hourly ->', bg: '#dfd4fe', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-premio.jpg', href: '{{appUrl}}/find-cars.html?service=hourly' },
                    { title: 'Partner Fleet ->', bg: '#f6e070', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/rownaa-earn-driver.jpg', href: '{{appUrl}}/owner-panel.html' }
                ],
                spotlights: [
                    { tag: 'Executive SUV', title: 'Toyota Land Cruiser Prado', oldPrice: '৳5,500', price: '৳4,500', imageUrl: '{{appUrl}}/assets/real/toyota-prado.jpg', href: '{{appUrl}}/checkout.html' },
                    { tag: 'Group Van · 11 Seats', title: 'Toyota HiAce Super GL', oldPrice: '৳4,200', price: '৳3,500', imageUrl: '{{appUrl}}/assets/real/toyota-hiace.jpg', href: '{{appUrl}}/checkout.html' }
                ]
            }),
            updatedAt: now
        },
        {
            id: 'flash_sale',
            name: 'VIP Noir Flash Sale (Black Friday Style)',
            category: 'marketing',
            designStyle: 'noir_luxury',
            subject: 'EXCLUSIVE VIP OFFER: Extra Savings on Rownaa Executive Rides',
            preheader: 'Limited-time Obsidian VIP privilege — redeem your priority promo code today.',
            badgeText: 'LIMITED EDITION FLASH DROP',
            headline: 'ROWNAA VIP FLASH',
            subheadline: 'TAKE AN EXTRA 25% OFF EXECUTIVE RIDES',
            bodyText: 'Step into dark-luxury chauffeur travel for Airport Transfers, Corporate Meetings, and Intercity Highways. Lock your flat tariff instantly before the offer window closes.',
            promoCode: 'VIPFLASH25',
            ctaText: 'CLAIM VIP RATE',
            ctaUrl: '{{appUrl}}/checkout.html',
            heroImageUrl: '{{appUrl}}/assets/real/toyota-prado.jpg',
            accentColor: '#d4ff00',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                finePrint: 'Valid on Airport, Hourly & Intercity rides across Dhaka, Sylhet & Chattogram. Verified fleet + 24/7 dispatch included.'
            }),
            updatedAt: now
        },
        {
            id: 'reengagement',
            name: 'Drop-Off & Incomplete Ride Recovery',
            category: 'marketing',
            designStyle: 'noir_luxury',
            subject: '{{firstName}}, your reserved ride fare is still unlocked',
            preheader: 'Complete your booking in 30 seconds with a priority discount code inside.',
            badgeText: 'YOUR ROUTE IS READY',
            headline: 'FINISH YOUR RIDE IN ONE TAP',
            subheadline: 'WE HELD YOUR VEHICLE RATE FOR YOU',
            bodyText: 'Notice you paused while planning a journey? Come back with priority dispatch, verified driver contact info, and instant digital receipts.',
            promoCode: 'COMEBACK15',
            ctaText: 'COMPLETE BOOKING NOW',
            ctaUrl: '{{appUrl}}/customer-panel.html?tab=book',
            heroImageUrl: '{{appUrl}}/assets/real/toyota-premio.jpg',
            accentColor: '#F09870',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                finePrint: 'Apply code at checkout. Valid for single or multi-day journeys with verified Rownaa chauffeurs.'
            }),
            updatedAt: now
        },
        {
            id: 'weekend_getaway',
            name: 'Weekend Intercity & Tour Showcase',
            category: 'marketing',
            designStyle: 'editorial_pastel',
            subject: 'Weekend Escape: Sylhet, Cox\'s Bazar & Bandarban Awaits',
            preheader: 'All-inclusive return tours with verified chauffeurs & spacious MPVs.',
            badgeText: 'WEEKEND TOUR SPECIAL',
            headline: 'ESCAPE THE CITY THIS WEEKEND',
            subheadline: 'Multi-day comfort with dedicated chauffeurs and highway-ready MPVs.',
            bodyText: 'Plan a stress-free family or corporate getaway to Cox\'s Bazar, Sylhet Tea Gardens, or Sajek. Fuel, tolls, and chauffeur allowance bundled clearly upfront.',
            promoCode: 'TOUR300',
            ctaText: 'VIEW TOUR PACKAGES',
            ctaUrl: '{{appUrl}}/customer-panel.html?tab=book',
            heroImageUrl: '{{appUrl}}/assets/real/toyota-noah.jpg',
            accentColor: '#10b981',
            isEnabled: 1,
            customBlocksJson: JSON.stringify({
                categories: [
                    { title: 'Dhaka -> Sylhet ->', bg: '#5a91bd', txtColor: '#ffffff', imageUrl: '{{appUrl}}/assets/real/toyota-noah.jpg', href: '{{appUrl}}/find-cars.html?service=tour' },
                    { title: 'Cox\'s Bazar Tour ->', bg: '#fedfef', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-prado.jpg', href: '{{appUrl}}/find-cars.html?service=tour' },
                    { title: 'Group HiAce 11s ->', bg: '#dfd4fe', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-hiace.jpg', href: '{{appUrl}}/find-cars.html?service=intercity' },
                    { title: 'Custom Charter ->', bg: '#f6e070', txtColor: '#3b3363', imageUrl: '{{appUrl}}/assets/real/toyota-premio.jpg', href: '{{appUrl}}/checkout.html' }
                ],
                spotlights: [
                    { tag: 'Best For Families', title: 'Toyota Noah 7-Seater Tour', oldPrice: '৳14,500', price: '৳12,800', imageUrl: '{{appUrl}}/assets/real/toyota-noah.jpg', href: '{{appUrl}}/checkout.html' }
                ]
            }),
            updatedAt: now
        }
    ];
}

function buildXhtmlHead(title, extraMediaCss = '') {
    return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
<meta charset="UTF-8" />
<meta content="width=device-width, initial-scale=1" name="viewport" />
<meta name="x-apple-disable-message-reformatting" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<meta content="telephone=no" name="format-detection" />
<title>${esc(title)}</title>
<!--[if (mso 16)]><style type="text/css">a {text-decoration: none;}</style><![endif]-->
<!--[if gte mso 9]><style>sup { font-size: 100% !important; }</style><![endif]-->
<!--[if gte mso 9]><noscript><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<!--[if !mso]><!-- --><link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;800&family=Plus+Jakarta+Sans:wght@600;800&family=Roboto:wght@400;700&display=swap" rel="stylesheet" /><!--<![endif]-->
<style type="text/css">
#outlook a { padding:0; }
span.MsoHyperlink, span.MsoHyperlinkFollowed { color:inherit; mso-style-priority:99; }
a.es-button { mso-style-priority:100!important; text-decoration:none!important; }
a[x-apple-data-detectors], #MessageViewBody a { color:inherit!important; text-decoration:none!important; font-size:inherit!important; font-family:inherit!important; font-weight:inherit!important; line-height:inherit!important; }
@media only screen and (max-width:600px) {
  .es-content table, .es-header table, .es-footer table, .es-content, .es-footer, .es-header,
  table.es-header-body, table.es-content-body, table.es-footer-body { width:100%!important; max-width:100%!important; min-width:0!important; }
  .es-left, .es-right, .es-adaptive table { width:100%!important; border-collapse:separate!important; float:none!important; }
  .adapt-img { width:100%!important; height:auto!important; }
  .es-m-p20b { padding-bottom:16px!important; }
  .es-m-txt-c { text-align:center!important; }
  .es-mobile-hidden { display:none!important; }
  .ee-mobile-pad { padding-left:14px!important; padding-right:14px!important; }
  .ee-otp-digits { font-size:26px!important; letter-spacing:6px!important; }
  .ee-promo-code { font-size:22px!important; letter-spacing:2px!important; word-break:break-word!important; }
  h1 { font-size:25px!important; line-height:122%!important; letter-spacing:0.02em!important; }
  h2 { font-size:20px!important; line-height:125%!important; }
  td, p, a, h1, h2, h3 { overflow-wrap:break-word; word-break:normal; }
  a.es-button { display:inline-block!important; font-size:14px!important; padding:12px 24px!important; }
  ${extraMediaCss}
}
</style>
</head>`;
}

function renderNoirLuxuryEmail(tpl, vars, extra) {
    const subject = interpolate(tpl.subject, vars);
    const preheader = interpolate(tpl.preheader, vars);
    const badge = interpolate(tpl.badgeText, vars);
    const headline = interpolate(tpl.headline, vars);
    const subheadline = interpolate(tpl.subheadline, vars);
    const bodyText = interpolate(tpl.bodyText, vars);
    const promoCode = interpolate(tpl.promoCode, vars).trim();
    const ctaText = interpolate(tpl.ctaText || 'OPEN ROWNAA', vars);
    const ctaUrl = safeHref(interpolate(tpl.ctaUrl, vars), vars.appUrl);
    const heroImg = safeHref(interpolate(tpl.heroImageUrl, vars), '');
    const accent = /^#[0-9a-f]{3,8}$/i.test(tpl.accentColor || '') ? tpl.accentColor : '#d4ff00';
    const finePrint = interpolate(extra.finePrint || 'Rownaa Mobility · Nationwide Chauffeur & Car Rental Network across 64 Districts.', vars);
    const unsubUrl = safeHref(vars.unsubscribeUrl, `${vars.appUrl}/customer-panel.html`);
    const viewUrl = safeHref(vars.viewInBrowserUrl, `${vars.appUrl}/api/email/view/${encodeURIComponent(tpl.id)}`);

    const html = `${buildXhtmlHead(subject)}
<body class="body" style="width:100%;height:100%;font-family:'Plus Jakarta Sans',tahoma,verdana,segoe,sans-serif;padding:0;Margin:0;background-color:#EFEFEF;">
<div dir="ltr" style="background-color:#EFEFEF;padding:12px 0;">
<table width="100%" cellspacing="0" cellpadding="0" role="none" style="border-collapse:collapse;width:100%;background-color:#EFEFEF;">
<tr><td align="center" style="padding:0;Margin:0;">

  <!-- Preheader Strip (Template 1 Style) -->
  <table cellspacing="0" cellpadding="0" align="center" class="es-content-body" role="none" style="border-collapse:collapse;background-color:#FFFFFF;width:600px;">
    <tr>
      <td style="padding:10px 18px;font-size:12px;color:#9ca3af;">
        <table width="100%" cellspacing="0" cellpadding="0" role="presentation">
          <tr>
            <td align="left" style="font-size:12px;color:#888888;"><strong>${esc(preheader)}</strong></td>
            <td align="right" class="es-mobile-hidden" style="font-size:12px;white-space:nowrap;"><a href="${esc(viewUrl)}" target="_blank" style="color:#888888;text-decoration:underline;">View in Browser</a></td>
          </tr>
        </table>
      </td>
    </tr>
  </table>

  <!-- Noir Obsidian Card Body -->
  <table cellspacing="0" cellpadding="0" align="center" class="es-content-body" role="none" style="border-collapse:collapse;background-color:#0e0e0e;width:600px;">
    <tr>
      <td align="center" style="padding:28px 24px 12px;background-color:#0e0e0e;">
        <a href="${esc(vars.appUrl)}" target="_blank" style="text-decoration:none;">
          <span style="display:inline-block;padding:6px 14px;border-radius:999px;background:#18181b;border:1px solid #2e2e36;color:${esc(accent)};font-size:13px;font-weight:800;letter-spacing:0.16em;text-transform:uppercase;">ROWNAA MOBILITY</span>
        </a>
        ${badge ? `<p style="Margin:14px 0 6px;font-size:11px;letter-spacing:0.22em;color:#F09870;font-weight:700;text-transform:uppercase;">${esc(badge)}</p>` : ''}
        <h1 style="Margin:8px 0 0;font-family:'Plus Jakarta Sans',Arial,sans-serif;font-size:32px;line-height:40px;font-weight:800;color:#ffffff;letter-spacing:0.06em;">${esc(headline)}</h1>
        ${subheadline ? `<p style="Margin:12px 0 0;font-family:Roboto,Arial,sans-serif;font-size:14px;line-height:22px;letter-spacing:0.08em;color:${esc(accent)};text-transform:uppercase;font-weight:700;">${esc(subheadline)}</p>` : ''}
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:10px 30px 20px;background-color:#0e0e0e;">
        <p style="Margin:0;font-size:15px;line-height:24px;color:#b8bcc8;">${esc(bodyText)}</p>
      </td>
    </tr>
    ${promoCode ? `
    <tr>
      <td align="center" style="padding:6px 24px 22px;background-color:#0e0e0e;">
        <table cellspacing="0" cellpadding="0" role="presentation" style="border-collapse:separate;border:1.5px dashed ${esc(accent)};background:#16181f;border-radius:8px;">
          <tr>
            <td align="center" style="padding:12px 26px;">
              <span style="font-size:12px;color:#aaaaaa;display:block;letter-spacing:0.08em;text-transform:uppercase;">Use Promo Code at Checkout</span>
              <span class="ee-promo-code" style="font-size:24px;font-weight:800;color:#ffffff;letter-spacing:0.16em;font-family:monospace;">${esc(promoCode)}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>` : ''}
    <tr>
      <td align="center" style="padding:0 20px 26px;background-color:#0e0e0e;">
        <span class="es-button-border" style="border:2px solid #ffffff;background:#ffffff;display:inline-block;border-radius:0px;">
          <a href="${esc(ctaUrl)}" target="_blank" class="es-button" style="font-family:Arial,sans-serif;font-size:15px;color:#0e0e0e;font-weight:800;padding:15px 38px;display:inline-block;background:#ffffff;letter-spacing:0.08em;text-decoration:none;">${esc(ctaText)}</a>
        </span>
      </td>
    </tr>
    ${heroImg ? `
    <tr>
      <td align="center" style="padding:0 24px 24px;background-color:#0e0e0e;">
        <a href="${esc(ctaUrl)}" target="_blank"><img src="${esc(heroImg)}" alt="Rownaa Fleet" width="520" class="adapt-img" style="display:block;border:0;border-radius:10px;max-width:100%;height:auto;" /></a>
      </td>
    </tr>` : ''}
    <tr>
      <td align="center" style="padding:16px 28px 24px;background-color:#141414;">
        <p style="Margin:0;font-size:13px;line-height:20px;color:#777777;font-weight:600;">${esc(finePrint)}</p>
      </td>
    </tr>
  </table>

  <!-- Clean Light Footer (Template 1 Style) -->
  <table cellspacing="0" cellpadding="0" align="center" class="es-footer-body" role="none" style="border-collapse:collapse;background-color:#F7F7F7;width:600px;">
    <tr>
      <td align="center" style="padding:22px 24px;">
        <p style="Margin:0 0 8px;font-size:13px;font-weight:700;color:#555555;">${esc(vars.brandName)} · Dhaka, Bangladesh</p>
        <p style="Margin:0 0 10px;font-size:12px;color:#999999;">Add <strong>${esc(vars.supportEmail)}</strong> to your contacts so your booking updates never hit spam.</p>
        <p style="Margin:0;font-size:12px;color:#aaaaaa;">
          <a href="${esc(vars.appUrl)}/find-cars.html" target="_blank" style="color:#d97706;text-decoration:underline;">Browse Fleet</a> &nbsp;|&nbsp;
          <a href="${esc(vars.appUrl)}/customer-panel.html" target="_blank" style="color:#d97706;text-decoration:underline;">Portal</a> &nbsp;|&nbsp;
          <a href="${esc(unsubUrl)}" target="_blank" style="color:#d97706;text-decoration:underline;">Unsubscribe</a>
        </p>
      </td>
    </tr>
  </table>

</td></tr></table>
</div></body></html>`;

    const text = `${headline}\n${subheadline}\n\n${bodyText}${promoCode ? `\n\nPromo Code: ${promoCode}` : ''}\n${ctaText}: ${ctaUrl}\n\nUnsubscribe: ${unsubUrl}`;
    return { subject, html, text };
}

function renderSecurityVaultEmail(tpl, vars, extra) {
    const subject = interpolate(tpl.subject, vars);
    const preheader = interpolate(tpl.preheader, vars);
    const badge = interpolate(tpl.badgeText || 'SECURITY VERIFICATION', vars);
    const headline = interpolate(tpl.headline, vars);
    const subheadline = interpolate(tpl.subheadline, vars);
    const bodyText = interpolate(tpl.bodyText, vars);
    const code = interpolate(vars.code || '------', vars);
    const ctaText = interpolate(tpl.ctaText || 'VERIFY NOW', vars);
    const ctaUrl = safeHref(interpolate(tpl.ctaUrl, vars), vars.appUrl);
    const accent = /^#[0-9a-f]{3,8}$/i.test(tpl.accentColor || '') ? tpl.accentColor : '#d4ff00';
    const footerTip = interpolate(extra.footerTip || 'This code expires in 15 minutes.', vars);
    const viewUrl = safeHref(vars.viewInBrowserUrl, `${vars.appUrl}/api/email/view/${encodeURIComponent(tpl.id)}`);

    const html = `${buildXhtmlHead(subject)}
<body class="body" style="width:100%;height:100%;font-family:'Plus Jakarta Sans',Arial,sans-serif;padding:0;Margin:0;background-color:#f4f4f8;">
<div dir="ltr" style="background-color:#f4f4f8;padding:16px 0;">
<table width="100%" cellspacing="0" cellpadding="0" role="none" style="border-collapse:collapse;width:100%;background-color:#f4f4f8;">
<tr><td align="center">

  <table cellspacing="0" cellpadding="0" align="center" class="es-header-body" role="none" style="border-collapse:collapse;background-color:#0b0d14;border-radius:18px 18px 0 0;width:600px;">
    <tr>
      <td style="padding:20px 28px;">
        <table width="100%" cellspacing="0" cellpadding="0" role="presentation">
          <tr>
            <td align="left">
              <span style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:0.08em;">ROWNAA<span style="color:${esc(accent)};">.</span></span>
            </td>
            <td align="right" style="font-size:12px;">
              <a href="${esc(viewUrl)}" target="_blank" style="color:#94a3b8;text-decoration:underline;">View in Browser</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:8px 28px 26px;">
        <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(212,255,0,0.14);color:${esc(accent)};font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;">${esc(badge)}</span>
        <h1 style="Margin:14px 0 6px;font-size:28px;line-height:34px;font-weight:800;color:#ffffff;">${esc(headline)}</h1>
        <p style="Margin:0;font-size:14px;line-height:21px;color:#cbd5e1;">${esc(subheadline)}</p>
      </td>
    </tr>
  </table>

  <table cellspacing="0" cellpadding="0" align="center" class="es-content-body" role="none" style="border-collapse:collapse;background-color:#ffffff;width:600px;">
    <tr>
      <td align="center" style="padding:28px 28px 14px;">
        <p style="Margin:0;font-size:15px;line-height:24px;color:#334155;">${esc(bodyText)}</p>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:10px 28px 22px;">
        <table width="100%" cellspacing="0" cellpadding="0" role="presentation" style="border-collapse:separate;background:#0f172a;border:3px dashed ${esc(accent)};border-radius:14px;">
          <tr>
            <td align="center" style="padding:22px 16px;">
              <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.18em;color:#94a3b8;text-transform:uppercase;margin-bottom:8px;">ONE-TIME 6-DIGIT CODE</span>
              <span class="ee-otp-digits" style="display:inline-block;font-family:'Courier New',monospace;font-size:38px;font-weight:900;letter-spacing:10px;color:${esc(accent)};">${esc(code)}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding:0 28px 26px;">
        <span style="background:${esc(accent)};border-radius:25px;display:inline-block;">
          <a href="${esc(ctaUrl)}" target="_blank" class="es-button" style="font-family:Arial,sans-serif;font-size:14px;font-weight:800;color:#09090b;padding:12px 30px;display:inline-block;border-radius:25px;text-decoration:none;">${esc(ctaText)}</a>
        </span>
      </td>
    </tr>
  </table>

  <table cellspacing="0" cellpadding="0" align="center" class="es-footer-body" role="none" style="border-collapse:collapse;background-color:#f8fafc;border-radius:0 0 18px 18px;border-top:1px solid #e2e8f0;width:600px;">
    <tr>
      <td align="center" style="padding:18px 28px;">
        <p style="Margin:0 0 6px;font-size:12px;line-height:18px;color:#64748b;">${esc(footerTip)}</p>
        <p style="Margin:0;font-size:12px;color:#94a3b8;">${esc(vars.brandName)} Security Desk · ${esc(preheader)}</p>
      </td>
    </tr>
  </table>

</td></tr></table>
</div></body></html>`;

    const text = `${headline}\n${subheadline}\n\nYour 6-digit code: ${code}\n\n${bodyText}\n${footerTip}\nOpen portal: ${ctaUrl}`;
    return { subject, html, text };
}

function renderEditorialPastelEmail(tpl, vars, extra) {
    const subject = interpolate(tpl.subject, vars);
    const preheader = interpolate(tpl.preheader, vars);
    const badge = interpolate(tpl.badgeText, vars);
    const headline = interpolate(tpl.headline, vars);
    const subheadline = interpolate(tpl.subheadline, vars);
    const bodyText = interpolate(tpl.bodyText, vars);
    const promoCode = interpolate(tpl.promoCode, vars).trim();
    const ctaText = interpolate(tpl.ctaText || 'BOOK NOW', vars);
    const ctaUrl = safeHref(interpolate(tpl.ctaUrl, vars), vars.appUrl);
    const heroImg = safeHref(interpolate(tpl.heroImageUrl, vars), '');
    const btnBg = /^#[0-9a-f]{3,8}$/i.test(tpl.accentColor || '') ? tpl.accentColor : '#FF74C7';
    const btnTxt = (btnBg.toLowerCase() === '#d4ff00' || btnBg.toLowerCase() === '#f6e070') ? '#09090b' : '#FFFBEC';
    const unsubUrl = safeHref(vars.unsubscribeUrl, `${vars.appUrl}/customer-panel.html`);
    const viewUrl = safeHref(vars.viewInBrowserUrl, `${vars.appUrl}/api/email/view/${encodeURIComponent(tpl.id)}`);

    const categories = Array.isArray(extra.categories) ? extra.categories : [];
    const catRows = [];
    for (let i = 0; i < categories.length; i += 2) {
        catRows.push(categories.slice(i, i + 2));
    }
    const spotlights = Array.isArray(extra.spotlights) ? extra.spotlights : [];

    const renderCategoryCell = (c, isLeft) => {
        const cTitle = esc(interpolate(c.title || 'Service', vars));
        const cHref = esc(safeHref(interpolate(c.href, vars), ctaUrl));
        const cImg = safeHref(interpolate(c.imageUrl, vars), '');
        const bg = esc(c.bg || '#dfd4fe');
        const txt = esc(c.txtColor || '#3b3363');
        return `<table cellpadding="0" cellspacing="0" align="${isLeft ? 'left' : 'right'}" class="${isLeft ? 'es-left' : 'es-right'}" role="none" style="border-collapse:collapse;float:${isLeft ? 'left' : 'right'};width:270px;">
          <tr><td class="${isLeft ? 'es-m-p20b' : ''}" style="padding:0;">
            <table cellpadding="0" cellspacing="0" width="100%" bgcolor="${bg}" style="border-collapse:separate;background-color:${bg};border-radius:12px;" role="presentation">
              <tr><td align="center" style="padding:14px 10px 8px;"><a href="${cHref}" target="_blank" style="text-decoration:none;font-family:Nunito,'Plus Jakarta Sans',sans-serif;font-size:17px;font-weight:800;color:${txt};">${cTitle}</a></td></tr>
              ${cImg ? `<tr><td align="center" style="padding:4px 10px 12px;"><a href="${cHref}" target="_blank"><img src="${esc(cImg)}" alt="${cTitle}" width="250" class="adapt-img" style="display:block;border:0;border-radius:10px;width:100%;height:145px;object-fit:cover;" /></a></td></tr>` : ''}
            </table>
          </td></tr>
        </table>`;
    };

    const categoriesHtml = catRows.length === 0 ? '' : `
  <table cellpadding="0" cellspacing="0" align="center" class="es-content-body" style="border-collapse:collapse;background-color:#f2f0fb;width:600px;" role="none">
    <tr><td align="center" style="padding:26px 20px 6px;"><h2 style="Margin:0;font-family:Nunito,'Plus Jakarta Sans',sans-serif;font-size:30px;font-weight:800;color:#4a4373;">Our Top Services</h2></td></tr>
    ${catRows.map(pair => `
    <tr><td style="padding:14px 20px 0;">
      <!--[if mso]><table style="width:560px" cellpadding="0" cellspacing="0"><tr><td style="width:270px" valign="top"><![endif]-->
      ${pair[0] ? renderCategoryCell(pair[0], true) : ''}
      <!--[if mso]></td><td style="width:20px"></td><td style="width:270px" valign="top"><![endif]-->
      ${pair[1] ? renderCategoryCell(pair[1], false) : ''}
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>`).join('')}
    <tr><td align="center" style="padding:22px 20px 28px;">
      <span style="background:${esc(btnBg)};border-radius:25px;display:inline-block;">
        <a href="${esc(ctaUrl)}" target="_blank" class="es-button" style="color:${esc(btnTxt)};font-size:15px;font-weight:800;padding:12px 34px;display:inline-block;background:${esc(btnBg)};border-radius:25px;font-family:Nunito,'Plus Jakarta Sans',sans-serif;text-decoration:none;">VIEW ALL SERVICES</a>
      </span>
    </td></tr>
  </table>`;

    const spotlightsHtml = spotlights.length === 0 ? '' : `
  <table cellpadding="0" cellspacing="0" align="center" class="es-content-body" style="border-collapse:collapse;background-color:#FFFBEC;width:600px;" role="none">
    <tr><td align="center" style="padding:26px 20px 6px;"><h2 style="Margin:0;font-family:Nunito,'Plus Jakarta Sans',sans-serif;font-size:28px;font-weight:800;color:#4a4373;">Featured Fleet Spotlights</h2></td></tr>
    ${spotlights.map((sp, idx) => {
        const spTitle = esc(interpolate(sp.title || '', vars));
        const spTag = esc(interpolate(sp.tag || '', vars));
        const oldP = esc(interpolate(sp.oldPrice || '', vars));
        const newP = esc(interpolate(sp.price || '', vars));
        const spHref = esc(safeHref(interpolate(sp.href, vars), ctaUrl));
        const spImg = esc(safeHref(interpolate(sp.imageUrl, vars), heroImg));
        const imgAlign = idx % 2 === 0 ? 'left' : 'right';
        const txtAlign = idx % 2 === 0 ? 'right' : 'left';
        return `
    <tr><td style="padding:14px 20px 20px;">
      <table cellpadding="0" cellspacing="0" width="100%" style="background:#ffffff;border:1px solid #ede9fe;border-radius:14px;border-collapse:separate;" role="presentation">
        <tr><td style="padding:14px;">
          <table cellpadding="0" cellspacing="0" align="${imgAlign}" class="${imgAlign === 'left' ? 'es-left' : 'es-right'}" role="none" style="width:240px;float:${imgAlign};">
            <tr><td class="es-m-p20b">${spImg ? `<a href="${spHref}" target="_blank"><img src="${spImg}" alt="${spTitle}" width="240" class="adapt-img" style="display:block;border:0;border-radius:10px;width:100%;height:150px;object-fit:cover;" /></a>` : ''}</td></tr>
          </table>
          <table cellpadding="0" cellspacing="0" align="${txtAlign}" class="${txtAlign === 'left' ? 'es-left' : 'es-right'}" role="none" style="width:270px;float:${txtAlign};">
            <tr><td align="center" style="padding:10px 8px;">
              ${spTag ? `<span style="font-size:11px;font-weight:800;color:#7c3aed;letter-spacing:0.08em;text-transform:uppercase;">${spTag}</span>` : ''}
              <h3 style="Margin:6px 0 8px;font-family:Nunito,'Plus Jakarta Sans',sans-serif;font-size:20px;color:#4a4373;">${spTitle}</h3>
              <p style="Margin:0 0 12px;font-size:17px;color:#4a4373;">${oldP ? `<s style="color:#a1a1aa;">${oldP}</s>&nbsp;` : ''}<strong style="color:#0f172a;">${newP}</strong></p>
              <a href="${spHref}" target="_blank" class="es-button" style="color:${esc(btnTxt)};font-size:14px;font-weight:800;padding:10px 26px;display:inline-block;background:${esc(btnBg)};border-radius:25px;font-family:Nunito,'Plus Jakarta Sans',sans-serif;text-decoration:none;">BOOK NOW</a>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </td></tr>`;
    }).join('')}
  </table>`;

    const html = `${buildXhtmlHead(subject)}
<body class="body" style="width:100%;height:100%;font-family:Nunito,'Plus Jakarta Sans',Arial,sans-serif;padding:0;Margin:0;background-color:#FFFFFF;">
<div dir="ltr" style="background-color:#FFFFFF;padding:10px 0;">
<table width="100%" cellspacing="0" cellpadding="0" role="none" style="border-collapse:collapse;width:100%;background-color:#FFFFFF;">
<tr><td align="center">

  <!-- Rounded Top Header (Template 2 Editorial Pastel Style) -->
  <table bgcolor="#FFFBEC" align="center" cellpadding="0" cellspacing="0" class="es-header-body" style="border-collapse:collapse;background-color:#FFFBEC;border-radius:20px 20px 0 0;width:600px;" role="none">
    <tr><td style="padding:18px 22px 10px;">
      <table width="100%" cellspacing="0" cellpadding="0" role="presentation">
        <tr>
          <td align="left" style="width:130px;">
            <a href="${esc(vars.appUrl)}" target="_blank" style="text-decoration:none;">
              <span style="display:inline-block;padding:8px 14px;background:#11131a;color:#d4ff00;border-radius:12px;font-weight:800;font-size:15px;letter-spacing:0.1em;">ROWNAA</span>
            </a>
          </td>
          <td align="right" style="font-family:Nunito,Roboto,sans-serif;font-size:12px;white-space:nowrap;">
            <a href="${esc(vars.appUrl)}" target="_blank" style="color:#837CA2;text-decoration:none;padding:0 6px;font-weight:700;">Home</a>
            <a href="${esc(vars.appUrl)}/find-cars.html" target="_blank" style="color:#837CA2;text-decoration:none;padding:0 6px;font-weight:700;">Fleet</a>
            <a href="${esc(viewUrl)}" target="_blank" style="color:#837CA2;text-decoration:underline;padding-left:6px;font-weight:700;">View</a>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>

  <!-- Hero Showcase Banner -->
  ${heroImg ? `
  <table cellspacing="0" cellpadding="0" bgcolor="#f2f0fb" align="center" class="es-content-body" role="none" style="border-collapse:collapse;background-color:#f2f0fb;width:600px;">
    <tr><td align="center" style="padding:14px 20px;"><a href="${esc(ctaUrl)}" target="_blank"><img src="${esc(heroImg)}" alt="Rownaa Fleet" width="560" class="adapt-img" style="display:block;border:0;border-radius:14px;max-width:100%;height:auto;" /></a></td></tr>
  </table>` : ''}

  <!-- Editorial Callout + Dotted Code Frame -->
  <table align="center" cellpadding="0" cellspacing="0" class="es-content-body" role="none" style="border-collapse:collapse;background-color:#FFFBEC;width:600px;">
    <tr><td align="center" style="padding:26px 24px 28px;">
      ${badge ? `<p style="Margin:0 0 8px;font-size:12px;font-weight:800;letter-spacing:0.14em;color:#837CA2;text-transform:uppercase;">${esc(badge)}</p>` : ''}
      <h1 style="Margin:0 0 10px;font-family:Nunito,'Plus Jakarta Sans',sans-serif;font-size:36px;line-height:44px;font-weight:800;color:#4a4373;">${esc(headline)}</h1>
      ${subheadline ? `<p style="Margin:0 0 14px;font-size:16px;line-height:24px;font-weight:700;color:#6d6496;">${esc(subheadline)}</p>` : ''}
      <p style="Margin:0 0 20px;font-size:14px;line-height:22px;color:#6d6496;">${esc(bodyText)}</p>

      ${promoCode ? `
      <table cellpadding="0" cellspacing="0" width="100%" style="border-collapse:separate;border:4px dotted #837ca2;border-radius:12px;background:#ffffff;margin-bottom:20px;" role="presentation">
        <tr><td align="center" style="padding:18px;">
          <span style="display:block;font-size:12px;font-weight:800;letter-spacing:0.12em;color:#837CA2;text-transform:uppercase;">EXCLUSIVE MEMBER CODE</span>
          <span class="ee-promo-code" style="display:block;font-size:30px;font-weight:900;letter-spacing:4px;color:#4a4373;margin-top:4px;">${esc(promoCode)}</span>
        </td></tr>
      </table>` : ''}

      <span style="background:${esc(btnBg)};border-radius:25px;display:inline-block;">
        <a href="${esc(ctaUrl)}" target="_blank" class="es-button" style="color:${esc(btnTxt)};font-size:16px;font-weight:800;padding:12px 36px;display:inline-block;background:${esc(btnBg)};border-radius:25px;font-family:Nunito,'Plus Jakarta Sans',sans-serif;text-decoration:none;">${esc(ctaText)}</a>
      </span>
    </td></tr>
  </table>

  ${categoriesHtml}
  ${spotlightsHtml}

  <!-- Rounded Footer (Template 2 Style) -->
  <table align="center" cellpadding="0" cellspacing="0" class="es-footer-body" style="border-collapse:collapse;background-color:#F2F0FB;border-radius:0 0 16px 16px;width:600px;" role="none">
    <tr><td align="center" style="padding:26px 22px;">
      <p style="Margin:0 0 10px;font-size:13px;color:#6d6496;">
        <a href="${esc(vars.appUrl)}/find-cars.html" target="_blank" style="color:#6d6496;text-decoration:none;padding:0 8px;">Fleet</a> ·
        <a href="${esc(vars.appUrl)}/corporate.html" target="_blank" style="color:#6d6496;text-decoration:none;padding:0 8px;">Corporate</a> ·
        <a href="${esc(vars.appUrl)}/customer-panel.html" target="_blank" style="color:#6d6496;text-decoration:none;padding:0 8px;">Portal</a>
      </p>
      <p style="Margin:0;font-size:12px;line-height:18px;color:#837CA2;">
        You are receiving this email from ${esc(vars.brandName)} (${esc(preheader)}).<br />
        <strong><a href="${esc(vars.appUrl)}/privacy.html" target="_blank" style="color:#837CA2;text-decoration:underline;">Privacy</a> | <a href="${esc(unsubUrl)}" target="_blank" style="color:#837CA2;text-decoration:underline;">Unsubscribe</a></strong>
      </p>
    </td></tr>
  </table>

</td></tr></table>
</div></body></html>`;

    const text = `${headline}\n${subheadline}\n\n${bodyText}${promoCode ? `\n\nExclusive Promo Code: ${promoCode}` : ''}\n${ctaText}: ${ctaUrl}\n\nUnsubscribe: ${unsubUrl}`;
    return { subject, html, text };
}

function sanitizeCustomEmailHtml(rawHtml) {
    return String(rawHtml || '')
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
        .replace(/<(svg|object|embed|applet|base|form|input|button|textarea|select|meta)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<(svg|object|embed|applet|base|form|input|button|textarea|select|meta)\b[^>]*\/?>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
        .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
        .replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, 'blocked:');
}

function renderEmailTemplate(template, runtimeVars = {}) {
    const vars = {
        appUrl: (env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
        brandName: 'Rownaa Mobility',
        supportEmail: env.EMAIL?.user || 'rownaatravel@gmail.com',
        firstName: runtimeVars.name ? String(runtimeVars.name).trim().split(' ')[0] : 'Valued Member',
        name: runtimeVars.name || 'Valued Member',
        email: runtimeVars.email || 'member@rownaa.com',
        code: runtimeVars.code || '482910',
        unsubscribeUrl: runtimeVars.unsubscribeUrl || '',
        viewInBrowserUrl: runtimeVars.viewInBrowserUrl || '',
        ...runtimeVars
    };
    let extra = {};
    if (template.customBlocksJson) {
        try {
            extra = typeof template.customBlocksJson === 'string'
                ? JSON.parse(template.customBlocksJson)
                : template.customBlocksJson;
        } catch (_) {
            extra = {};
        }
    }
    const customRaw = template.customHtml !== undefined ? template.customHtml : extra.customHtml;
    if (customRaw && String(customRaw).trim()) {
        const subject = interpolate(template.subject, vars);
        const safeVars = { ...vars };
        const html = sanitizeCustomEmailHtml(interpolate(String(customRaw), safeVars, { escapeValues: true }));
        const text = `${interpolate(template.headline || subject, vars)}\n${interpolate(template.bodyText || '', vars)}\nOpen: ${safeHref(interpolate(template.ctaUrl, vars), vars.appUrl)}`;
        return { subject, html, text };
    }
    const style = template.designStyle || 'editorial_pastel';
    if (style === 'noir_luxury') return renderNoirLuxuryEmail(template, vars, extra);
    if (style === 'security_vault') return renderSecurityVaultEmail(template, vars, extra);
    return renderEditorialPastelEmail(template, vars, extra);
}

module.exports = {
    getDefaultEmailTemplates,
    renderEmailTemplate
};
