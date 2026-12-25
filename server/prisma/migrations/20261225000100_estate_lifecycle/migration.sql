-- AlterTable
ALTER TABLE `membership_records` ADD COLUMN `lastAssignedAt` DATETIME(3) NULL,
    ADD COLUMN `routing` JSON NULL;

-- AlterTable
ALTER TABLE `lead_records` ADD COLUMN `requirements` JSON NULL;

-- AlterTable
ALTER TABLE `inventory_unit_records` ADD COLUMN `modelUrl` TEXT NULL,
    ADD COLUMN `photoUrl` TEXT NULL,
    ADD COLUMN `planUrl` TEXT NULL;

-- AlterTable
ALTER TABLE `sales_deal_records` ADD COLUMN `approvedBy` VARCHAR(191) NULL,
    ADD COLUMN `terms` JSON NULL;

-- CreateTable
CREATE TABLE `lead_channels` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `campaign` VARCHAR(191) NOT NULL,
    `project` VARCHAR(191) NULL,
    `secretHash` VARCHAR(191) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdDate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lead_channels_organizationId_active_idx`(`organizationId`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `estate_items` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `unitId` VARCHAR(191) NULL,
    `buyerId` VARCHAR(191) NULL,
    `dealId` VARCHAR(191) NULL,
    `parentId` VARCHAR(191) NULL,
    `kind` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `ownerId` VARCHAR(191) NULL,
    `dueAt` DATETIME(3) NULL,
    `amount` DECIMAL(18, 2) NULL,
    `details` JSON NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdDate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedDate` DATETIME(3) NOT NULL,

    INDEX `estate_items_organizationId_projectId_kind_idx`(`organizationId`, `projectId`, `kind`),
    INDEX `estate_items_organizationId_buyerId_idx`(`organizationId`, `buyerId`),
    INDEX `estate_items_organizationId_status_dueAt_idx`(`organizationId`, `status`, `dueAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `estate_journals` (
    `id` VARCHAR(191) NOT NULL,
    `organizationId` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `reference` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NOT NULL,
    `debit` VARCHAR(191) NOT NULL,
    `credit` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(18, 2) NOT NULL,
    `postedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `postedBy` VARCHAR(191) NOT NULL,
    `reconciledAt` DATETIME(3) NULL,
    `bankReference` VARCHAR(191) NULL,

    INDEX `estate_journals_organizationId_projectId_postedAt_idx`(`organizationId`, `projectId`, `postedAt`),
    UNIQUE INDEX `estate_journals_organizationId_reference_key`(`organizationId`, `reference`),
    UNIQUE INDEX `estate_journals_organizationId_bankReference_key`(`organizationId`, `bankReference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

