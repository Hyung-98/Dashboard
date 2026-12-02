-- 미국 주식 거래소 코드 (KIS API: NAS=Nasdaq, NYS=NYSE, AMS=AMEX). 국내 주식은 NULL.
ALTER TABLE stock_holdings
ADD COLUMN exchange TEXT CHECK (exchange IN ('NAS', 'NYS', 'AMS', NULL));

COMMENT ON COLUMN stock_holdings.exchange IS 'US stock exchange code for KIS API: NAS (Nasdaq), NYS (NYSE), AMS (AMEX). NULL for KR stocks.';
