#ifndef DATABASE_H
#define DATABASE_H

#define STORE_DATABASE_DELAY    20

#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSettings>
#include <QTimer>

struct User
{
    QString password, secret;
    bool privileged;
};

struct Session
{
    QString user, address, agent;
    qint64 timestamp;
};

class Database : public QObject
{
    Q_OBJECT

public:

    Database(QSettings *config, QObject *parent);
    ~Database(void);

    inline bool passive(void) { return m_passive; }

    inline void updateDasboards(const QJsonArray &data) { m_dashboards = data; }
    inline void updateIcons(const QJsonObject &data) { m_icons = data; }
    inline void updateNames(const QJsonObject &data) { m_names = data; }

    inline QMap <QString, User> &users(void) { return m_users; }
    inline QMap <QString, Session> &sessions(void) { return m_sessions; }

    void init(void);
    void store(bool sync = false, bool publish = true);

    QByteArray randomData(int length);

private:

    QTimer *m_timer;
    QFile m_file;
    bool m_sync, m_publish, m_passive;

    QJsonArray m_dashboards;
    QJsonObject m_icons, m_names;

    QMap <QString, User> m_users;
    QMap <QString, Session> m_sessions;

private slots:

    void writeDatabase(void);

};

#endif
