#include <QRandomGenerator>
#include "controller.h"
#include "database.h"
#include "logger.h"

Database::Database(QSettings *config, QObject *parent) : QObject(parent), m_timer(new QTimer(this)), m_sync(false)
{
    m_file.setFileName(config->value("server/database", "/opt/homed-web/database.json").toString());
    m_passive = config->value("server/passive", false).toBool();

    connect(m_timer, &QTimer::timeout, this, &Database::write);
    m_timer->setSingleShot(true);
}

Database::~Database(void)
{
    m_sync = true;
    write();
}

void Database::init(void)
{
    QJsonObject json, users, sessions;
    bool check = false;

    if (m_file.open(QFile::ReadOnly))
    {
        json = QJsonDocument::fromJson(m_file.readAll()).object();
        m_file.close();
    }

    users = json.value("users").toObject();
    sessions = json.value("sessions").toObject();

    m_adminToken = json.value("adminToken").toString();
    m_guestToken = json.value("guestToken").toString();
    m_dashboards = json.value("dashboards").toArray();
    m_icons = json.value("icons").toObject();
    m_names = json.value("names").toObject();

    for (auto it = users.begin(); it != users.end(); it++)
    {
        QJsonObject item = it.value().toObject();
        m_users.insert(it.key(), {item.value("password").toString(), item.value("secret").toString(), item.value("privileged").toBool()});
    }

    for (auto it = sessions.begin(); it != sessions.end(); it++)
    {
        QJsonObject item = it.value().toObject();
        m_sessions.insert(it.key(), {item.value("user").toString(), item.value("address").toString(), item.value("agent").toString(), item.value("timestamp").toVariant().toLongLong()});
    }

    if (m_adminToken.isEmpty())
    {
        resetAdminToken();
        check = true;
    }

    if (m_guestToken.isEmpty())
    {
        resetGuestToken();
        check = true;
    }

    if (!check)
        return;

    write();
}

void Database::store(bool sync)
{
    if (sync)
        m_sync = true;

    m_timer->start(STORE_DELAY);
}

QByteArray Database::randomData(int length)
{
    QByteArray data;

    for (int i = 0; i < length; i++)
        data.append(static_cast <char> (QRandomGenerator::global()->generate()));

    return data;
}

void Database::write(void)
{
    HOMEd *homed = reinterpret_cast <HOMEd*> (parent());
    QJsonObject json = {{"timestamp", QDateTime::currentSecsSinceEpoch()}, {"version", SERVICE_VERSION}};

    if (!m_dashboards.isEmpty())
        json.insert("dashboards", m_dashboards);

    if (!m_icons.isEmpty())
        json.insert("icons", m_icons);

    if (!m_names.isEmpty())
        json.insert("names", m_names);

    if (!m_passive)
        homed->mqttPublishStatus(json);

    if (!m_sync)
        return;

    if (!m_users.isEmpty())
    {
        QJsonObject users;

        for (auto it = m_users.begin(); it != m_users.end(); it++)
        {
            QJsonObject item = {{"password", it.value().password}};

            if (!it.value().secret.isEmpty())
                item.insert("secret", it.value().secret);

            if (it.value().privileged)
                item.insert("privileged", true);

            users.insert(it.key(), item);
        }

        json.insert("users", users);
    }

    if (!m_sessions.isEmpty())
    {
        QJsonObject sessions;

        for (auto it = m_sessions.begin(); it != m_sessions.end(); it++)
            sessions.insert(it.key(), QJsonObject {{"user", it.value().user}, {"address", it.value().address}, {"agent", it.value().agent}, {"timestamp", it.value().timestamp}});

        json.insert("sessions", sessions);
    }

    json.insert("adminToken", m_adminToken);
    json.insert("guestToken", m_guestToken);
    m_sync = false;

    if (homed->writeFile(m_file, QJsonDocument(json).toJson(QJsonDocument::Compact)))
        return;

    logWarning << "Database not stored";
}
