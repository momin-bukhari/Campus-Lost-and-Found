# Campus Lost & Found ERD

All 16 application tables and their 31 foreign-key relationships. Each table shows its primary and foreign keys. [Prisma schema](schema.prisma) · [PostgreSQL migration](migrations/20261209000000_core/migration.sql)

```mermaid
erDiagram
    direction LR
    User ||..o{ RefreshToken : "has"
    User ||--o{ DeskAssignment : "works at"
    Desk ||--o{ DeskAssignment : "has operators"
    School |o..o{ Location : "may include"
    School |o..o{ Desk : "may affiliate with"
    Location ||..o{ Desk : "hosts"
    User |o..o{ LostRequest : "requests"
    User ||..o{ LostRequest : "files"
    Desk |o..o{ LostRequest : "records desk filing"
    User |o..o{ FoundItem : "finds"
    User ||..o{ FoundItem : "files"
    Desk |o..o{ FoundItem : "records desk filing"
    Desk |o..o{ FoundItem : "holds in custody"
    Location ||..o{ FoundItem : "is original find location"
    Category ||..o{ LostRequest : "selected for"
    Category |o..o{ FoundItem : "classifies"
    LostRequest ||..o{ LostRequestArea : "covers"
    School |o..o{ LostRequestArea : "sets whole school"
    Location |o..o{ LostRequestArea : "sets specific location"
    LostRequest |o..o{ ReportPhoto : "attaches"
    FoundItem |o..o{ ReportPhoto : "attaches"
    User ||..o{ Claim : "submits"
    FoundItem ||..o{ Claim : "receives"
    FoundItem ||..o{ Handover : "has pickup history"
    Claim |o..o{ Handover : "may support pickup"
    User ||..o{ Handover : "records"
    User |o..o{ Handover : "collects"
    FoundItem ||..o{ MatchNotification : "triggers"
    MatchNotification ||--o{ _MatchedLostRequests : "groups"
    LostRequest ||--o{ _MatchedLostRequests : "is included"
    User |o..o{ AuditEvent : "acts"

    User {
        uuid id PK
    }

    RefreshToken {
        uuid id PK
        uuid userId FK
    }

    School {
        uuid id PK
    }

    Location {
        uuid id PK
        uuid schoolId FK
    }

    Desk {
        uuid id PK
        uuid locationId FK
        uuid schoolId FK
    }

    DeskAssignment {
        uuid deskId PK, FK
        uuid userId PK, FK
    }

    Category {
        uuid id PK
    }

    LostRequest {
        uuid id PK
        uuid requesterId FK
        uuid filedById FK
        uuid filedAtDeskId FK
        uuid categoryId FK
    }

    LostRequestArea {
        uuid id PK
        uuid lostRequestId FK
        uuid schoolId FK
        uuid locationId FK
    }

    FoundItem {
        uuid id PK
        uuid finderId FK
        uuid filedById FK
        uuid filedAtDeskId FK
        uuid categoryId FK
        uuid foundLocationId FK
        uuid deskId FK
    }

    ReportPhoto {
        uuid id PK
        uuid foundItemId FK
        uuid lostRequestId FK
    }

    Claim {
        uuid id PK
        uuid foundItemId FK
        uuid reporterId FK
    }

    Handover {
        uuid id PK
        uuid foundItemId FK
        uuid claimId FK
        uuid operatorId FK
        uuid recipientId FK
    }

    MatchNotification {
        uuid id PK
        uuid foundItemId FK
    }

    AuditEvent {
        uuid id PK
        uuid actorId FK
        string subjectType
        uuid subjectId "application-level reference"
    }

    _MatchedLostRequests {
        uuid A PK, FK
        uuid B PK, FK
    }
```
