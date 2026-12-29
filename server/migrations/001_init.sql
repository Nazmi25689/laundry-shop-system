-- Phase 1 Initial Schema (PostgreSQL DDL)
-- 5 business tables + 1 staff table, all tenant-isolated with composite (tenant_id, id) keys.

CREATE TABLE IF NOT EXISTS staff_users (
    tenant_id       UUID        NOT NULL,
    id              UUID        NOT NULL,
    username        VARCHAR(64) NOT NULL,
    display_name    VARCHAR(64) NOT NULL,
    password_hash   TEXT        NOT NULL,
    role            VARCHAR(16) NOT NULL CHECK (role IN ('MANAGER', 'CLERK')),
    is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT uq_staff_tenant_username UNIQUE (tenant_id, username)
);

CREATE TABLE IF NOT EXISTS customers (
    tenant_id       UUID        NOT NULL,
    id              UUID        NOT NULL,
    name            VARCHAR(64) NOT NULL,
    phone           VARCHAR(32) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT uq_customers_tenant_phone UNIQUE (tenant_id, phone)
);

CREATE TABLE IF NOT EXISTS orders (
    tenant_id            UUID        NOT NULL,
    id                   UUID        NOT NULL,
    order_no             VARCHAR(32) NOT NULL,
    customer_id          UUID        NOT NULL,
    customer_name        VARCHAR(64) NOT NULL,
    created_by           UUID        NOT NULL,
    received_at          TIMESTAMPTZ NOT NULL,
    amount_fen           INTEGER     NOT NULL CHECK (amount_fen >= 0),
    expected_pickup_date DATE        NOT NULL,
    note                 TEXT,
    status               VARCHAR(32) NOT NULL CHECK (
        status IN ('RECEIVED', 'WASHING', 'READY', 'PICKED_UP', 'ON_HOLD', 'EXCEPTION_CLOSED')
    ),
    version              INTEGER     NOT NULL CHECK (version >= 1),
    ready_at             TIMESTAMPTZ,
    picked_up_at         TIMESTAMPTZ,
    picked_up_by         UUID,
    pickup_code_mac      BYTEA,
    create_request_id    UUID        NOT NULL,
    create_fingerprint   BYTEA       NOT NULL,
    storage_terms        TEXT,
    agreement_note       TEXT,
    dispute_terms        TEXT,
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT uq_orders_tenant_order_no UNIQUE (tenant_id, order_no),
    CONSTRAINT uq_orders_tenant_create_req UNIQUE (tenant_id, create_request_id),
    CONSTRAINT fk_orders_customer FOREIGN KEY (tenant_id, customer_id)
        REFERENCES customers (tenant_id, id),
    CONSTRAINT fk_orders_created_by FOREIGN KEY (tenant_id, created_by)
        REFERENCES staff_users (tenant_id, id),
    CONSTRAINT fk_orders_picked_up_by FOREIGN KEY (tenant_id, picked_up_by)
        REFERENCES staff_users (tenant_id, id),
    CONSTRAINT chk_orders_pickup_pair CHECK (
        (picked_up_at IS NULL AND picked_up_by IS NULL)
        OR (picked_up_at IS NOT NULL AND picked_up_by IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_tenant_pickup_mac
    ON orders (tenant_id, pickup_code_mac)
    WHERE pickup_code_mac IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_tenant_received
    ON orders (tenant_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_customer_received
    ON orders (tenant_id, customer_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_status_dates
    ON orders (tenant_id, status, expected_pickup_date, ready_at);

CREATE TABLE IF NOT EXISTS order_items (
    tenant_id        UUID        NOT NULL,
    id               UUID        NOT NULL,
    order_id         UUID        NOT NULL,
    item_no          INTEGER     NOT NULL CHECK (item_no >= 1),
    garment_type     VARCHAR(64) NOT NULL,
    note             TEXT,
    color            VARCHAR(32),
    service_type     VARCHAR(32),
    existing_damage  TEXT,
    accessories      TEXT,
    tag_no           VARCHAR(64),
    rack_no          VARCHAR(32),
    status           VARCHAR(32) NOT NULL CHECK (
        status IN ('RECEIVED', 'WASHING', 'READY', 'PICKED_UP', 'EXCEPTION_CLOSED')
    ),
    issue_kind       VARCHAR(16) CHECK (issue_kind IN ('DAMAGED', 'MISSING')),
    issue_note       TEXT,
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT uq_order_items_order_item_no UNIQUE (tenant_id, order_id, item_no),
    CONSTRAINT uq_order_items_composite_ref UNIQUE (tenant_id, order_id, id),
    CONSTRAINT fk_order_items_order FOREIGN KEY (tenant_id, order_id)
        REFERENCES orders (tenant_id, id),
    CONSTRAINT chk_order_items_issue_pair CHECK (
        (issue_kind IS NULL AND issue_note IS NULL)
        OR (issue_kind IS NOT NULL AND issue_note IS NOT NULL AND LENGTH(TRIM(issue_note)) > 0)
    )
);

CREATE TABLE IF NOT EXISTS order_status_logs (
    tenant_id          UUID        NOT NULL,
    id                 UUID        NOT NULL,
    order_id           UUID        NOT NULL,
    item_id            UUID        NOT NULL,
    actor_id           UUID        NOT NULL,
    occurred_at        TIMESTAMPTZ NOT NULL,
    action             VARCHAR(32) NOT NULL CHECK (
        action IN (
            'RECEIVE', 'START_WASH', 'MARK_READY', 'REWASH', 'MOVE_RACK',
            'REPORT_ISSUE', 'RESUME', 'CLOSE_EXCEPTION', 'PICKUP', 'REISSUE_CODE'
        )
    ),
    order_version      INTEGER     NOT NULL CHECK (order_version >= 1),
    from_status        VARCHAR(32),
    to_status          VARCHAR(32) NOT NULL,
    from_issue         VARCHAR(16),
    to_issue           VARCHAR(16),
    from_order_status  VARCHAR(32),
    to_order_status    VARCHAR(32) NOT NULL,
    reason             TEXT,
    from_rack_no       VARCHAR(32),
    to_rack_no         VARCHAR(32),
    resolution_kind    VARCHAR(64),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT uq_logs_tenant_order_ver_item UNIQUE (tenant_id, order_id, order_version, item_id),
    CONSTRAINT fk_logs_item FOREIGN KEY (tenant_id, order_id, item_id)
        REFERENCES order_items (tenant_id, order_id, id),
    CONSTRAINT fk_logs_actor FOREIGN KEY (tenant_id, actor_id)
        REFERENCES staff_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_logs_tenant_order_occurred
    ON order_status_logs (tenant_id, order_id, order_version ASC, occurred_at ASC);

CREATE TABLE IF NOT EXISTS order_item_photos (
    tenant_id        UUID        NOT NULL,
    id               UUID        NOT NULL,
    order_id         UUID        NOT NULL,
    item_id          UUID        NOT NULL,
    storage_key      TEXT        NOT NULL,
    mime_type        VARCHAR(32) NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    size_bytes       INTEGER     NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    garment_detail   TEXT        NOT NULL,
    watermark_text   TEXT        NOT NULL,
    taken_at         TIMESTAMPTZ NOT NULL,
    created_by       UUID        NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT fk_photos_item FOREIGN KEY (tenant_id, order_id, item_id)
        REFERENCES order_items (tenant_id, order_id, id),
    CONSTRAINT fk_photos_creator FOREIGN KEY (tenant_id, created_by)
        REFERENCES staff_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_photos_tenant_order_item
    ON order_item_photos (tenant_id, order_id, item_id, created_at ASC);
