# وضعیت پروژه SMART SIGNAL AI

## ثبت‌شده در مخزن
- داشبورد فارسی RTL و API سلامت
- دریافت کندل Binance Spot با تایم‌فریم‌های مجاز 5m، 15m، 1h، 4h و 1d
- اسکن محدود حداکثر ۲۰ جفت‌ارز USDT با بیشترین حجم ۲۴ ساعته؛ چهار worker هم‌زمان
- اندیکاتورهای EMA، SMA، RSI، MACD line/signal/histogram، Bollinger Bands و ATR
- سطوح حمایت/مقاومت و Fibonacci retracement
- خروجی rule-based شامل BUY/SELL/WAIT، امتیاز، Entry، SL، پنج TP و R:R نظری
- ثبت/بستن Paper Trade در حافظه موقت
- تست‌های واحد برای محاسبات و خروجی تحلیل

## هنوز فعال/تکمیل نشده
- Supabase: schema اولیه موجود است، اما adapter و احراز هویت به برنامه متصل نیست؛ ذخیره‌سازی فعلی in-memory و ناپایدار است.
- بک‌تست و گزارش عملکرد تاریخی
- پیاده‌سازی معتبر SMC، FVG، Order Block، BOS/CHOCH و liquidity sweep
- Whale tracking و news/social sentiment
- کاربران، نقش‌ها، VIP، مدیریت ادمین و Telegram
- استقرار production، مانیتورینگ و تست end-to-end

## محدودیت عملیاتی
- منبع بازار Binance Spot عمومی است؛ Toobit و Futures متصل نیستند.
- تحلیل، rule-based است و مدل AI آموزش‌دیده نیست.
- معاملات صرفاً Paper Trading هستند و هیچ سفارش واقعی ارسال نمی‌شود.
- تا زمان اجرای موفق CI و تست زنده API، آمادگی production تأیید نشده است.
