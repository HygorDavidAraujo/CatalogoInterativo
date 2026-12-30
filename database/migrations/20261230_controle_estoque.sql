BEGIN;
ALTER TABLE vinhos ADD COLUMN IF NOT EXISTS estoque_fisico INTEGER NOT NULL DEFAULT 0 CHECK (estoque_fisico BETWEEN 0 AND 9999999);
ALTER TABLE vinhos ADD COLUMN IF NOT EXISTS estoque_versao INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS carrinhos_estoque (
    id UUID PRIMARY KEY,
    revisao INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reservas_carrinho (
    carrinho_id UUID NOT NULL REFERENCES carrinhos_estoque(id) ON DELETE CASCADE,
    vinho_id INTEGER NOT NULL REFERENCES vinhos(id) ON DELETE CASCADE,
    quantidade INTEGER NOT NULL CHECK (quantidade BETWEEN 1 AND 999),
    expira_em TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (carrinho_id, vinho_id)
);
CREATE INDEX IF NOT EXISTS idx_reservas_carrinho_vinho ON reservas_carrinho(vinho_id, expira_em);
CREATE TABLE IF NOT EXISTS estoque_pedidos (
    pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
    vinho_id INTEGER NOT NULL REFERENCES vinhos(id),
    quantidade INTEGER NOT NULL CHECK (quantidade BETWEEN 1 AND 999),
    estado VARCHAR(20) NOT NULL CHECK (estado IN ('reservado','baixado','liberado','pendente')),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (pedido_id, vinho_id)
);
CREATE INDEX IF NOT EXISTS idx_estoque_pedidos_vinho ON estoque_pedidos(vinho_id, estado);

CREATE OR REPLACE FUNCTION unidades_reservadas(produto INTEGER, excluir_carrinho UUID DEFAULT NULL)
RETURNS INTEGER LANGUAGE SQL STABLE AS $$
    SELECT (COALESCE((SELECT SUM(quantidade) FROM reservas_carrinho
        WHERE vinho_id = produto AND expira_em > CURRENT_TIMESTAMP
        AND (excluir_carrinho IS NULL OR carrinho_id <> excluir_carrinho)),0)
        + COALESCE((SELECT SUM(quantidade) FROM estoque_pedidos
        WHERE vinho_id = produto AND estado = 'reservado'),0))::INTEGER;
$$;

CREATE OR REPLACE FUNCTION validar_estoque_fisico() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.estoque_fisico < unidades_reservadas(NEW.id) THEN
        RAISE EXCEPTION 'ESTOQUE_MENOR_QUE_RESERVADO' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.estoque_fisico IS DISTINCT FROM OLD.estoque_fisico THEN
        NEW.estoque_versao := OLD.estoque_versao + 1;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS vinhos_validar_estoque ON vinhos;
CREATE TRIGGER vinhos_validar_estoque BEFORE INSERT OR UPDATE OF estoque_fisico ON vinhos
FOR EACH ROW EXECUTE FUNCTION validar_estoque_fisico();
COMMIT;
