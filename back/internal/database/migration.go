package database

import (
    "fmt"

    "gorm.io/gorm"

    "asygram/back/internal/models"
)

func Migrate(db *gorm.DB) error {
    if err := db.AutoMigrate(
        &models.User{},
        &models.Friendship{},
        &models.MessageRegister{},
        &models.UserNotificationSubscription{},
    ); err != nil {
        return fmt.Errorf("auto-migration failed: %w", err)
    }

    return nil
}