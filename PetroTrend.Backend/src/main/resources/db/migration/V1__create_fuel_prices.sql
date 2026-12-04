CREATE TABLE fuel_prices (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    fuel_symbol VARCHAR(8)    NOT NULL CHECK (fuel_symbol IN ('ON', 'PB95', 'PB98', 'LPG')),
    currency    VARCHAR(3)    NOT NULL CHECK (currency IN ('PLN', 'USD', 'EUR')),
    price       NUMERIC(6, 2) NOT NULL CHECK (price > 0),
    date        DATE          NOT NULL,
    source      VARCHAR(64),
    created_at  TIMESTAMPTZ   NOT NULL
);

CREATE UNIQUE INDEX fuel_prices_fuel_symbol_currency_date_key ON fuel_prices (fuel_symbol, currency, date DESC);
CREATE INDEX fuel_prices_date_idx ON fuel_prices (date);
