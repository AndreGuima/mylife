import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from core.security import validate_and_hash_password
from fastapi import HTTPException
from models.auth_login_attempt import AuthLoginAttempt
from models.password_reset import PasswordResetToken
from models.user import User
from sqlalchemy.orm import Session

# ==========================
# Configurações do domínio
# ==========================
TOKEN_TTL_MINUTES = 30


class PasswordResetService:
    # --------------------------------------------------
    # 🔐 Criar token de reset
    # --------------------------------------------------
    @staticmethod
    def create_reset_token(
        db: Session,
        user: User,
    ) -> str:
        """
        Cria um token de reset de senha.

        Retorna o TOKEN PURO (para envio por email).
        O banco armazena apenas o HASH.
        """

        # 1️⃣ Invalidar tokens anteriores
        db.query(PasswordResetToken).filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        ).update(
            {"used_at": datetime.now(UTC)},
            synchronize_session=False,
        )

        # 2️⃣ Gerar token seguro
        raw_token = secrets.token_urlsafe(48)

        # 3️⃣ Gerar hash do token
        token_hash = PasswordResetService._hash_token(raw_token)

        # 4️⃣ Criar registro
        reset = PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=datetime.now(UTC) + timedelta(minutes=TOKEN_TTL_MINUTES),
        )

        db.add(reset)
        db.commit()
        db.refresh(reset)

        # ⚠️ Retornar apenas o token puro
        return raw_token

    # --------------------------------------------------
    # 🔒 Hash helper
    # --------------------------------------------------
    @staticmethod
    def _hash_token(raw_token: str) -> str:
        return hashlib.sha256(raw_token.encode()).hexdigest()

    @staticmethod
    def reset_password(
        db: Session,
        raw_token: str,
        new_password: str,
    ) -> bool:
        now = datetime.now(UTC)
        token_hash = PasswordResetService._hash_token(raw_token)

        try:
            # 🔒 Lock pessimista no token
            reset = (
                db.query(PasswordResetToken)
                .filter(
                    PasswordResetToken.token_hash == token_hash,
                    PasswordResetToken.used_at.is_(None),
                    PasswordResetToken.expires_at > now,
                )
                .with_for_update()
                .first()
            )

            if not reset:
                return False

            user = reset.user

            # 🔐 Atualiza senha
            user.password_hash = validate_and_hash_password(new_password)

            # 🔒 Invalida TODOS os tokens do usuário (incluindo este)
            db.query(PasswordResetToken).filter(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
            ).update(
                {"used_at": now},
                synchronize_session=False,
            )

            # 🔓 Senha nova: remove bloqueios de login por tentativas antigas
            db.query(AuthLoginAttempt).filter(
                AuthLoginAttempt.email == user.email.strip().lower(),
            ).delete(synchronize_session=False)

            db.commit()
            return True

        except HTTPException:
            db.rollback()
            raise  # 👈 deixa a validação subir
        except Exception:
            db.rollback()
            return False
