# Campus Lost & Found ERD

The diagrams show the core report lifecycle and the tables added for MVP operations. Relationships spanning the two diagrams share the same table names. [Prisma schema](schema.prisma) · [Core migration](migrations/20261209000000_core/migration.sql) · [MVP migration](migrations/20261209010000_mvp_workflows/migration.sql)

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
        uuid familyId FK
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
        uuid predictedCategoryId FK
        uuid mergedIntoId FK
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
        uuid replacesHandoverId FK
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
        uuid deskId FK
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

## MVP operations

```mermaid
erDiagram
    direction LR
    User ||..o{ AccountToken : verifies
    User ||--o{ SessionFamily : authenticates
    SessionFamily ||..o{ RefreshToken : rotates
    Desk ||--o{ DeskServiceLocation : serves
    Location ||--o{ DeskServiceLocation : covered
    Desk ||--o{ DeskTagCounter : numbers
    FoundItem |o..o{ FoundItem : merges
    Category |o..o{ FoundItem : predicts
    Handover |o..o| Handover : replaces
    Desk |o..o{ AuditEvent : scopes
    User ||..o{ Sighting : observes
    FoundItem ||..o{ Sighting : tracks
    LostRequest ||--o{ DismissedMatch : dismisses
    FoundItem ||--o{ DismissedMatch : suggested
    User ||..o{ InternalNote : writes
    FoundItem |o..o{ InternalNote : annotated
    LostRequest |o..o{ InternalNote : annotated
    User ||..o{ UserFlag : flagged
    User ||..o{ UserFlag : files
    User |o..o{ UserFlag : resolves
    Desk ||..o{ UserFlag : scopes
    User ||..o{ InboxEntry : receives
    User ||--o{ CommandResult : submits
    User ||..o{ StagedUpload : uploads
    ReportPhoto |o..o| StagedUpload : consumes

    AccountToken {
        uuid id PK
        uuid userId FK
    }

    SessionFamily {
        uuid id PK
        uuid userId PK, FK
    }

    RateLimitBucket {
        string key PK
    }

    DeskServiceLocation {
        uuid deskId PK, FK
        uuid locationId PK, FK
    }

    DeskTagCounter {
        uuid deskId PK, FK
        date month PK
    }

    Sighting {
        uuid id PK
        uuid foundItemId FK
        uuid actorId FK
    }

    DismissedMatch {
        uuid lostRequestId PK, FK
        uuid foundItemId PK, FK
    }

    InternalNote {
        uuid id PK
        uuid authorId FK
        uuid foundItemId FK
        uuid lostRequestId FK
    }

    UserFlag {
        uuid id PK
        uuid userId FK
        uuid deskId FK
        uuid authorId FK
        uuid resolvedById FK
    }

    InboxEntry {
        uuid id PK
        uuid userId FK
    }

    OutboxJob {
        uuid id PK
    }

    CommandResult {
        uuid actorId PK, FK
        string route PK
        string key PK
    }

    StagedUpload {
        uuid id PK
        uuid uploaderId FK
        uuid photoId FK
    }

    CampusSettings {
        int id PK
    }
```
