// Newsletter signup with marketing consent, shared by /insights/ and /subscribe/.
// Submits to HubSpot's Forms API with legalConsentOptions so the contact is
// opted in to the Retailer Insights & Product Updates subscription type, and
// pushes a sign_up event to the dataLayer once HubSpot accepts it.
(function () {
  const HUBSPOT_PORTAL_ID = '244231130';
  const HUBSPOT_NEWSLETTER_FORM_ID = 'fbf9e8be-47f5-49b4-803f-afbd7afefc53';
  // Numeric ID of the "Retailer Insights & Product Updates" subscription type.
  // HubSpot's settings screen doesn't show it: get it from
  // GET https://api.hubapi.com/communication-preferences/v3/definitions
  const RETAILER_INSIGHTS_SUBSCRIPTION_ID = 4350220713;

  // Must match the checkbox label on both pages word for word: HubSpot stores
  // this text as the record of what the visitor agreed to.
  const CONSENT_TEXT = 'Yes, send me EVERYAISLE retailer insights and product updates. I can unsubscribe at any time.';
  const PROCESSING_TEXT = 'EVERYAISLE will use your email address to send the updates you request.';

  function getHubspotCookie() {
    const match = document.cookie.match(/(?:^|; )hubspotutk=([^;]*)/);
    return match ? match[1] : null;
  }

  function init() {
    const form = document.getElementById('newsletterForm');
    if (!form) return;

    const success = document.getElementById('newsletterSuccess');
    const error = document.getElementById('newsletterError');
    const errorText = error.querySelector('p');
    const defaultErrorText = errorText.textContent;
    // Intro elements hidden once the visitor has subscribed
    const hideOnSuccess = document.querySelectorAll('[data-newsletter-hide-on-success]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const submitBtn = form.querySelector('.form-btn');
      const originalText = submitBtn.textContent;

      function showError(message) {
        errorText.textContent = message || defaultErrorText;
        error.style.display = 'block';
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
      }

      error.style.display = 'none';

      if (!RETAILER_INSIGHTS_SUBSCRIPTION_ID) {
        console.error('Newsletter: RETAILER_INSIGHTS_SUBSCRIPTION_ID is not set');
        showError();
        return;
      }

      submitBtn.textContent = 'Subscribing...';
      submitBtn.disabled = true;

      const email = form.querySelector('input[name="email"]').value;
      const consentBox = form.querySelector('[name=marketing_consent]');

      const context = {
        pageUri: window.location.href,
        pageName: document.title
      };
      const hutk = getHubspotCookie();
      if (hutk) context.hutk = hutk;

      const hubspotData = {
        submittedAt: Date.now(),
        fields: [{ name: 'email', value: email }],
        context: context,
        legalConsentOptions: {
          consent: {
            consentToProcess: true,
            text: PROCESSING_TEXT,
            communications: [{
              value: consentBox.checked,
              subscriptionTypeId: RETAILER_INSIGHTS_SUBSCRIPTION_ID,
              text: CONSENT_TEXT
            }]
          }
        }
      };

      try {
        const response = await fetch(
          `https://api.hsforms.com/submissions/v3/integration/submit/${HUBSPOT_PORTAL_ID}/${HUBSPOT_NEWSLETTER_FORM_ID}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(hubspotData)
          }
        );
        const responseData = await response.json();

        if (response.ok) {
          // Count the signup in GA4 (via GTM). No personal data goes in the dataLayer.
          window.dataLayer = window.dataLayer || [];
          window.dataLayer.push({
            event: 'sign_up',
            form_name: 'newsletter'
          });

          form.style.display = 'none';
          hideOnSuccess.forEach((el) => { el.style.display = 'none'; });
          success.style.display = 'block';
        } else {
          console.error('HubSpot submission error:', responseData);
          const message = responseData.errors && responseData.errors.length
            ? responseData.errors.map((err) => err.message).join(', ')
            : null;
          showError(message);
        }
      } catch (err) {
        console.error('Network error:', err);
        showError();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
