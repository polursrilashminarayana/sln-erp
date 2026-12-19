// Words for the new boutique website: everything the old site had (SDICT) plus the new features.
import { SDICT, type SLang } from '../shop/i18n';

const en = {
  ...SDICT.en,
  shopNow: 'Shop the collection', exploreAll: 'Explore all', viewAll: 'View all', categories: 'Categories', account: 'Account', bag: 'Bag',
  occasions: 'Shop by occasion', occasion: 'Occasion', newArrivals: 'New arrivals', bestsellers: 'Bestsellers', lookbook: 'The lookbook', shopLook: 'Shop this look',
  storiesTitle: 'Collections', trustTitle: 'Why shop with us', lovedBy: 'Loved by our customers', visitStore: 'Visit our store in Polur',
  joinWa: 'Get new arrivals & offers on WhatsApp', joinWaBtn: 'Join on WhatsApp', offers: 'Offers', offersTitle: 'Offers for you', useCode: 'Use code',
  copied: 'Code copied', autoApplied: 'applied automatically', applyCoupon: 'Apply', couponCode: 'Coupon code', couponApplied: 'Coupon applied',
  removeCoupon: 'Remove', youSave: 'You save', discount: 'Discount', freeDeliveryGap: 'Add {x} more for FREE delivery', freeDeliveryYes: 'Yay! You get FREE delivery',
  newTag: 'NEW', bestsellerTag: 'Bestseller', onlyLeft: 'Only {n} left', quickView: 'Quick view', viewDetails: 'View full details',
  sizeChart: 'Size chart', noSizeChart: 'Ask us on WhatsApp for exact measurements.', notifyMe: 'Notify me', notifyTitle: 'Tell me when it is back',
  notifyDone: 'Done! We will message you on WhatsApp when it is back.', checkDelivery: 'Check delivery', enterPincode: 'Enter pincode',
  deliverTo: 'Delivers to', codAvailable: 'Cash on delivery available', share: 'Share', careTitle: 'Care', careText: 'Dry clean silks. Wash cottons in cold water, dry in shade. Iron on low heat.',
  deliveryExchange: 'Delivery & exchange', reviews: 'Reviews', writeReview: 'Write a review', reviewLogin: 'Log in to write a review (only buyers can review).',
  yourRating: 'Your rating', yourReview: 'Tell others about the fit, fabric and colour', submit: 'Submit', reviewThanks: 'Thank you for your review!',
  noReviews: 'No reviews yet.', basedOn: 'based on {n} reviews', completeLook: 'Complete the look', recentlyViewed: 'Recently viewed',
  login: 'Log in', signup: 'Create account', logout: 'Log out', pin: 'PIN (4–6 digits)', newPin: 'Choose a PIN (4–6 digits)', hello: 'Hello',
  myOrders: 'My orders', noOrders: 'No orders yet.', savedAddress: 'Saved address', loginWhy: 'Log in to see your orders, save your address and write reviews.',
  loginNudge: 'Have an account? Log in to fill your details', noAccount: 'New here?', haveAccount: 'Already have an account?', forgotPin: 'Forgot PIN? Message us on WhatsApp.',
  stepBag: 'Bag', stepDetails: 'Details', stepPay: 'Payment', placeOrderSecure: 'Place order securely', all: 'All', newest: 'Newest', sortBest: 'Bestsellers',
  sortDiscount: 'Biggest discount', price: 'Price', under: 'Under', rating4: '4★ & above', clearAll: 'Clear all', apply: 'Apply', showResults: 'Show {n} products',
  comingSoon: 'This collection is coming soon. Meanwhile, see our bestsellers.', menu: 'Menu', close: 'Close', hours: 'Hours', searchHint: 'Popular',
  recentSearches: 'Recent searches', saved: 'Saved', previewNote: 'Preview of the new website — orders placed here are real.',
  inclTaxes: 'Inclusive of all taxes', mrp: 'MRP', video: 'Video', tapZoom: 'Tap photo to zoom', offPrice: 'Offer price', moreColours: '+{n} colours',
};
type BKey = keyof typeof en;

const ta: Record<BKey, string> = {
  ...SDICT.ta,
  shopNow: 'தொகுப்பைப் பாருங்கள்', exploreAll: 'அனைத்தையும் பாருங்கள்', viewAll: 'அனைத்தும்', categories: 'வகைகள்', account: 'கணக்கு', bag: 'கூடை',
  occasions: 'நிகழ்வுவாரியாக வாங்குங்கள்', occasion: 'நிகழ்வு', newArrivals: 'புதிய வரவுகள்', bestsellers: 'அதிகம் விற்பவை', lookbook: 'லுக்புக்', shopLook: 'இந்த லுக்கை வாங்குங்கள்',
  storiesTitle: 'தொகுப்புகள்', trustTitle: 'எங்களிடம் ஏன் வாங்க வேண்டும்', lovedBy: 'வாடிக்கையாளர்கள் சொல்வது', visitStore: 'போளூர் கடைக்கு வாருங்கள்',
  joinWa: 'புதிய வரவுகள் & சலுகைகள் WhatsApp-ல் பெறுங்கள்', joinWaBtn: 'WhatsApp-ல் சேருங்கள்', offers: 'சலுகைகள்', offersTitle: 'உங்களுக்கான சலுகைகள்', useCode: 'குறியீடு',
  copied: 'குறியீடு நகலெடுக்கப்பட்டது', autoApplied: 'தானாகச் சேர்க்கப்படும்', applyCoupon: 'பயன்படுத்து', couponCode: 'கூப்பன் குறியீடு', couponApplied: 'கூப்பன் சேர்க்கப்பட்டது',
  removeCoupon: 'நீக்கு', youSave: 'உங்கள் சேமிப்பு', discount: 'தள்ளுபடி', freeDeliveryGap: 'இலவச டெலிவரிக்கு இன்னும் {x} சேர்க்கவும்', freeDeliveryYes: 'உங்களுக்கு இலவச டெலிவரி!',
  newTag: 'புதிது', bestsellerTag: 'அதிகம் விற்பது', onlyLeft: '{n} மட்டுமே உள்ளது', quickView: 'விரைவுப் பார்வை', viewDetails: 'முழு விவரம்',
  sizeChart: 'அளவு அட்டவணை', noSizeChart: 'சரியான அளவுகளுக்கு WhatsApp-ல் கேளுங்கள்.', notifyMe: 'வந்தவுடன் சொல்', notifyTitle: 'மீண்டும் வந்தவுடன் சொல்லுங்கள்',
  notifyDone: 'சரி! மீண்டும் வந்தவுடன் WhatsApp-ல் தெரிவிப்போம்.', checkDelivery: 'டெலிவரி பாருங்கள்', enterPincode: 'பின்கோடு',
  deliverTo: 'டெலிவரி', codAvailable: 'டெலிவரியில் பணம் செலுத்தலாம்', share: 'பகிர்', careTitle: 'பராமரிப்பு', careText: 'பட்டுப் புடவைகளை டிரை கிளீன் செய்யுங்கள். பருத்தியை குளிர்ந்த நீரில் துவைத்து நிழலில் உலர்த்துங்கள். குறைந்த சூட்டில் அயர்ன் செய்யுங்கள்.',
  deliveryExchange: 'டெலிவரி & மாற்றம்', reviews: 'மதிப்புரைகள்', writeReview: 'மதிப்புரை எழுது', reviewLogin: 'மதிப்புரை எழுத லாக் இன் செய்யுங்கள் (வாங்கியவர்கள் மட்டும்).',
  yourRating: 'உங்கள் மதிப்பீடு', yourReview: 'அளவு, துணி, நிறம் பற்றி மற்றவர்களுக்குச் சொல்லுங்கள்', submit: 'சமர்ப்பி', reviewThanks: 'உங்கள் மதிப்புரைக்கு நன்றி!',
  noReviews: 'இன்னும் மதிப்புரைகள் இல்லை.', basedOn: '{n} மதிப்புரைகளின் அடிப்படையில்', completeLook: 'லுக்கை முழுமையாக்குங்கள்', recentlyViewed: 'சமீபத்தில் பார்த்தவை',
  login: 'லாக் இன்', signup: 'கணக்கு உருவாக்கு', logout: 'வெளியேறு', pin: 'PIN (4–6 இலக்கம்)', newPin: 'PIN தேர்ந்தெடுங்கள் (4–6 இலக்கம்)', hello: 'வணக்கம்',
  myOrders: 'என் ஆர்டர்கள்', noOrders: 'இன்னும் ஆர்டர்கள் இல்லை.', savedAddress: 'சேமித்த முகவரி', loginWhy: 'உங்கள் ஆர்டர்களைப் பார்க்க, முகவரியைச் சேமிக்க, மதிப்புரை எழுத லாக் இன் செய்யுங்கள்.',
  loginNudge: 'கணக்கு உள்ளதா? லாக் இன் செய்தால் விவரங்கள் தானாக நிரம்பும்', noAccount: 'புதியவரா?', haveAccount: 'ஏற்கனவே கணக்கு உள்ளதா?', forgotPin: 'PIN மறந்துவிட்டதா? WhatsApp-ல் தொடர்பு கொள்ளுங்கள்.',
  stepBag: 'கூடை', stepDetails: 'விவரங்கள்', stepPay: 'பணம்', placeOrderSecure: 'பாதுகாப்பாக ஆர்டர் செய்', all: 'அனைத்தும்', newest: 'புதியவை', sortBest: 'அதிகம் விற்பவை',
  sortDiscount: 'அதிக தள்ளுபடி', price: 'விலை', under: 'கீழ்', rating4: '4★ மற்றும் மேல்', clearAll: 'அனைத்தையும் நீக்கு', apply: 'பயன்படுத்து', showResults: '{n} பொருட்களைக் காட்டு',
  comingSoon: 'இந்தத் தொகுப்பு விரைவில் வரும். அதுவரை அதிகம் விற்பவற்றைப் பாருங்கள்.', menu: 'மெனு', close: 'மூடு', hours: 'நேரம்', searchHint: 'பிரபலமானவை',
  recentSearches: 'சமீபத்திய தேடல்கள்', saved: 'சேமிக்கப்பட்டது', previewNote: 'புதிய இணையதளத்தின் முன்னோட்டம் — இங்கே செய்யும் ஆர்டர்கள் உண்மையானவை.',
  inclTaxes: 'அனைத்து வரிகளும் உட்பட', mrp: 'MRP', video: 'வீடியோ', tapZoom: 'பெரிதாக்க படத்தைத் தட்டுங்கள்', offPrice: 'சலுகை விலை', moreColours: '+{n} நிறங்கள்',
};

export type Key = BKey;
export const DICT: Record<SLang, Record<Key, string>> = { en, ta };
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));
