-- Promoções são opcionais e começam desativadas para todos os rótulos.
BEGIN;
ALTER TABLE vinhos ADD COLUMN IF NOT EXISTS promocao_ativa BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vinhos ADD COLUMN IF NOT EXISTS promocao_tipo VARCHAR(20) NOT NULL DEFAULT 'percentual';
ALTER TABLE vinhos ADD COLUMN IF NOT EXISTS promocao_valor NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE vinhos DROP CONSTRAINT IF EXISTS vinhos_promocao_valida;
ALTER TABLE vinhos ADD CONSTRAINT vinhos_promocao_valida CHECK (
    promocao_tipo IN ('percentual','valor_fixo') AND promocao_valor BETWEEN 0 AND 999999.99
    AND (NOT promocao_ativa OR (
        promocao_valor > 0 AND (
            (promocao_tipo = 'percentual' AND promocao_valor < 100
                AND ROUND(preco * (1 - promocao_valor / 100), 2) BETWEEN 0.01 AND preco - 0.01)
            OR (promocao_tipo = 'valor_fixo' AND promocao_valor <= preco - 0.01)
        )
    ))
);
COMMIT;
