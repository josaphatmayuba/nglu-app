import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { DRIZZLE } from "../database/database.constants";
import { realEstateContractTemplates, realEstateProperties } from "../database/schema";
import type { Database } from "../database/types";
import {
  CONTRACT_TEMPLATE_TYPES,
  type ContractTemplateType,
  CreateContractTemplateDto,
  UpdateContractTemplateDto,
} from "./dto/contract-template.dto";

@Injectable()
export class ContractTemplatesService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async list(orgId: number) {
    return this.db
      .select()
      .from(realEstateContractTemplates)
      .where(and(eq(realEstateContractTemplates.organizationId, orgId), eq(realEstateContractTemplates.isDeleted, 0)))
      .orderBy(asc(realEstateContractTemplates.type), desc(realEstateContractTemplates.isActive), desc(realEstateContractTemplates.id));
  }

  async getById(id: number, orgId: number) {
    const rows = await this.db
      .select()
      .from(realEstateContractTemplates)
      .where(and(eq(realEstateContractTemplates.id, id), eq(realEstateContractTemplates.organizationId, orgId)))
      .limit(1);

    if (!rows.length) throw new NotFoundException("Modèle de contrat introuvable.");
    return rows[0];
  }

  /**
   * Modele actif pour un type : d'abord celui reserve au bien, sinon le modele general
   * (property_id NULL). Ne retourne jamais le modele reserve a un autre bien.
   */
  async getActiveByType(type: ContractTemplateType, orgId: number, propertyId?: number | null) {
    const base = [
      eq(realEstateContractTemplates.organizationId, orgId),
      eq(realEstateContractTemplates.type, type),
      eq(realEstateContractTemplates.isActive, true),
      eq(realEstateContractTemplates.isDeleted, 0),
    ];

    if (propertyId) {
      const reserved = await this.db
        .select()
        .from(realEstateContractTemplates)
        .where(and(...base, eq(realEstateContractTemplates.propertyId, Number(propertyId))))
        .orderBy(desc(realEstateContractTemplates.id))
        .limit(1);
      if (reserved[0]) return reserved[0];
    }

    const general = await this.db
      .select()
      .from(realEstateContractTemplates)
      .where(and(...base, isNull(realEstateContractTemplates.propertyId)))
      .orderBy(desc(realEstateContractTemplates.id))
      .limit(1);

    return general[0] ?? null;
  }

  /** Refuse un modele reserve a un AUTRE bien que celui du bail. */
  async assertTemplateAllowedForProperty(templateId: number, propertyId: number | null | undefined, orgId: number) {
    const template = await this.getById(templateId, orgId).catch(() => null);
    if (!template || template.propertyId == null) return;
    if (Number(template.propertyId) !== Number(propertyId ?? 0)) {
      throw new BadRequestException(
        "Ce modèle de contrat est réservé à un autre bien. Choisissez le modèle général ou celui de ce bien.",
      );
    }
  }

  private async assertPropertyInOrg(propertyId: number, orgId: number) {
    const rows = await this.db
      .select({ id: realEstateProperties.id })
      .from(realEstateProperties)
      .where(
        and(
          eq(realEstateProperties.id, propertyId),
          eq(realEstateProperties.organizationId, orgId),
          eq(realEstateProperties.isActive, 1),
        ),
      )
      .limit(1);
    if (!rows.length) throw new BadRequestException("Bien introuvable pour ce modèle de contrat.");
  }

  async create(dto: CreateContractTemplateDto, orgId: number, userId?: number) {
    this.assertType(dto.type);
    if (dto.propertyId != null) await this.assertPropertyInOrg(dto.propertyId, orgId);

    const [result] = await this.db.insert(realEstateContractTemplates).values({
      organizationId: orgId,
      name: dto.name,
      type: dto.type,
      body: dto.body,
      description: dto.description ?? null,
      isActive: dto.isActive ?? false,
      propertyId: dto.propertyId ?? null,
      version: 1,
      createdBy: userId ?? null,
      updatedBy: userId ?? null,
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    });

    const id = Number(result.insertId);

    if (dto.isActive) {
      await this.setActive(id, orgId, userId);
    }

    return this.getById(id, orgId);
  }

  async update(id: number, dto: UpdateContractTemplateDto, orgId: number, userId?: number) {
    const current = await this.getById(id, orgId);

    if (dto.type) this.assertType(dto.type);
    if (dto.propertyId != null) await this.assertPropertyInOrg(dto.propertyId, orgId);

    const bodyChanged = dto.body !== undefined && dto.body !== current.body;

    await this.db
      .update(realEstateContractTemplates)
      .set({
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.body !== undefined ? { body: dto.body } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.propertyId !== undefined ? { propertyId: dto.propertyId } : {}),
        ...(bodyChanged ? { version: current.version + 1 } : {}),
        updatedBy: userId ?? current.updatedBy ?? null,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(and(eq(realEstateContractTemplates.id, id), eq(realEstateContractTemplates.organizationId, orgId)));

    if (dto.isActive === true) {
      await this.setActive(id, orgId, userId);
    } else if (dto.isActive === false) {
      await this.db
        .update(realEstateContractTemplates)
        .set({ isActive: false, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(and(eq(realEstateContractTemplates.id, id), eq(realEstateContractTemplates.organizationId, orgId)));
    } else if (current.isActive) {
      // Modele deja actif dont la portee (type / bien) change : un seul actif par portee.
      const typeChanged = dto.type !== undefined && dto.type !== current.type;
      const propertyChanged =
        dto.propertyId !== undefined && (dto.propertyId ?? null) !== (current.propertyId ?? null);
      if (typeChanged || propertyChanged) await this.setActive(id, orgId, userId);
    }

    return this.getById(id, orgId);
  }

  async setActive(id: number, orgId: number, userId?: number) {
    const template = await this.getById(id, orgId);

    await this.db
      .update(realEstateContractTemplates)
      .set({ isActive: false, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(
        and(
          eq(realEstateContractTemplates.organizationId, orgId),
          eq(realEstateContractTemplates.type, template.type),
          // Meme portee seulement : general avec general, ou meme bien.
          template.propertyId == null
            ? isNull(realEstateContractTemplates.propertyId)
            : eq(realEstateContractTemplates.propertyId, Number(template.propertyId)),
          ne(realEstateContractTemplates.id, id),
        ),
      );

    await this.db
      .update(realEstateContractTemplates)
      .set({
        isActive: true,
        updatedBy: userId ?? template.updatedBy ?? null,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(and(eq(realEstateContractTemplates.id, id), eq(realEstateContractTemplates.organizationId, orgId)));

    return this.getById(id, orgId);
  }

  async duplicate(id: number, orgId: number, userId?: number) {
    const source = await this.getById(id, orgId);

    const [result] = await this.db.insert(realEstateContractTemplates).values({
      organizationId: orgId,
      name: `${source.name} (copie)`,
      type: source.type,
      body: source.body,
      description: source.description ?? null,
      isActive: false,
      propertyId: source.propertyId ?? null,
      version: 1,
      createdBy: userId ?? null,
      updatedBy: userId ?? null,
      createdAt: sql`CURRENT_TIMESTAMP`,
      updatedAt: sql`CURRENT_TIMESTAMP`,
    });

    return this.getById(Number(result.insertId), orgId);
  }

  async remove(id: number, orgId: number) {
    const template = await this.getById(id, orgId);

    // Un modele reserve actif peut etre supprime : le modele general prend le relais.
    if (template.isActive && template.propertyId == null) {
      throw new BadRequestException(
        "Impossible de supprimer un modèle actif. Activez un autre modèle de ce type d'abord.",
      );
    }

    await this.db
      .update(realEstateContractTemplates)
      .set({ isDeleted: 1, isActive: false, updatedAt: sql`CURRENT_TIMESTAMP` })
      .where(and(eq(realEstateContractTemplates.id, id), eq(realEstateContractTemplates.organizationId, orgId)));
    return { message: "Modèle supprimé." };
  }

  /**
   * Replace [PLACEHOLDER] tokens in a template body with provided values.
   * - Case-insensitive on the placeholder name (Lookup is normalized to upper)
   * - Whitespace inside brackets is tolerated
   * - Unknown placeholders are kept verbatim so the gestionnaire sees what's missing
   */
  static applyVariables(body: string, vars: Record<string, string | null | undefined>): string {
    const normalized: Record<string, string> = {};
    for (const [key, value] of Object.entries(vars)) {
      normalized[key.toUpperCase().trim()] = value == null || value === "" ? "" : String(value);
    }

    // Conditional sections: {{#if NOM}}...{{/if}} — the whole block is dropped
    // when the variable is empty/unknown, kept (and its placeholders resolved)
    // otherwise. Lets optional articles (conditions, garant...) disappear
    // instead of leaving an orphan placeholder in the signed contract.
    const withSections = body.replace(
      /\{\{\s*#if\s+([^{}]+?)\s*\}\}([\s\S]*?)\{\{\s*\/if\s*\}\}/g,
      (_match, raw: string, inner: string) => {
        const key = raw.toUpperCase().trim();
        return normalized[key] ? inner : "";
      },
    );

    return withSections.replace(/\[\s*([^\[\]]+?)\s*\]/g, (match, raw: string) => {
      const key = raw.toUpperCase().trim();
      if (key in normalized) {
        const value = normalized[key];
        return value || match;
      }
      return match;
    });
  }

  private assertType(type: string) {
    if (!CONTRACT_TEMPLATE_TYPES.includes(type as ContractTemplateType)) {
      throw new BadRequestException(
        `Type de modèle invalide. Valeurs acceptées: ${CONTRACT_TEMPLATE_TYPES.join(", ")}.`,
      );
    }
  }
}
