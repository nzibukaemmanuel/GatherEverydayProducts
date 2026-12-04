export interface InfoSection {
  heading: string;
  body: string[];
}

export interface InfoPage {
  title: string;
  lede: string;
  sections: InfoSection[];
}

/**
 * Policy and help copy. The shipping figures mirror the server's pricing rules; the returns,
 * privacy and terms wording is a starting draft the shop owner should review before launch.
 */
export const INFO_PAGES: Record<string, InfoPage> = {
  journal: {
    title: 'Journal',
    lede: 'Stories, care guides and ideas for everyday living are on their way.',
    sections: [
      {
        heading: 'Coming soon',
        body: ['We are still writing the first entries. Subscribe to the newsletter at the bottom of the home page and we will let you know when they are up.'],
      },
    ],
  },
  'gift-cards': {
    title: 'Gift cards',
    lede: 'Gift cards are not available yet.',
    sections: [
      {
        heading: 'Coming soon',
        body: ['We are working on gift cards. In the meantime, browse the shop or get in touch and we will help you pick a gift.'],
      },
    ],
  },
  'shipping-returns': {
    title: 'Shipping & returns',
    lede: 'How delivery works and what to do if something is not right.',
    sections: [
      {
        heading: 'Shipping costs',
        body: [
          'Orders of $75 / RWF 111,000 or more ship free. Smaller orders pay a flat $6 / RWF 9,000.',
          'Shipping is calculated in the currency you check out with, and is shown before you pay.',
        ],
      },
      {
        heading: 'Processing and delivery',
        body: [
          'We prepare an order once your payment is confirmed. You will get an email when it ships, and you can follow its progress any time on the Track an order page.',
        ],
      },
      {
        heading: 'Returns',
        body: [
          'If an item arrives damaged or is not what you ordered, contact us within 7 days of delivery with your order number and we will make it right.',
          'Orders that are still awaiting payment can be cancelled from the order page at no cost.',
        ],
      },
    ],
  },
  faq: {
    title: 'Frequently asked questions',
    lede: 'Quick answers to the things we are asked most.',
    sections: [
      {
        heading: 'Do I need an account to order?',
        body: ['No. You can check out as a guest with your email, but an account lets you see all your orders in one place.'],
      },
      {
        heading: 'How can I pay?',
        body: ['Orders in RWF can be paid with MTN or Airtel mobile money. You approve the payment on your phone.'],
      },
      {
        heading: 'How do I track my order?',
        body: ['Use the Track an order page with your order number and email, or open My orders if you are signed in.'],
      },
      {
        heading: 'Can I cancel an order?',
        body: ['Yes, while it is still awaiting payment. Open the order and choose Cancel order. Paid orders need a message to us.'],
      },
      {
        heading: 'I forgot my password',
        body: ['Choose Log in, then Forgot password. We will email you a link that works for 30 minutes.'],
      },
    ],
  },
  privacy: {
    title: 'Privacy policy',
    lede: 'What we collect and why.',
    sections: [
      {
        heading: 'What we collect',
        body: [
          'Your name, email and delivery address when you order or create an account, and your email if you join our newsletter or write to us.',
          'Passwords are stored only as a one-way hash. We never see or store your mobile money PIN.',
        ],
      },
      {
        heading: 'How we use it',
        body: [
          'To process and deliver your orders, email you about them, answer your questions and, if you subscribed, send the newsletter.',
          'We do not sell your personal information.',
        ],
      },
      {
        heading: 'Your choices',
        body: ['Contact us to correct or delete your information, or to be removed from the newsletter.'],
      },
    ],
  },
  terms: {
    title: 'Terms of service',
    lede: 'The basics of buying from Gather.',
    sections: [
      {
        heading: 'Orders',
        body: [
          'An order is confirmed once payment is received. Prices and stock can change until then.',
          'We may cancel an order we cannot fulfil, and will refund any payment made for it.',
        ],
      },
      {
        heading: 'Accounts',
        body: ['Keep your password private. You are responsible for activity on your account.'],
      },
      {
        heading: 'Changes',
        body: ['We may update these terms from time to time. Continued use of the site means you accept the current version.'],
      },
    ],
  },
  about: {
    title: 'About Gather',
    lede: 'Fashion and everyday goods, chosen for how they age.',
    sections: [
      {
        heading: 'What we do',
        body: [
          'Gather brings together fashion and everyday goods for the kitchen, living room, bath, garden and desk, picked for how well they hold up rather than how they photograph.',
        ],
      },
    ],
  },
};
