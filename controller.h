#ifndef CONTROLLER_H
#define CONTROLLER_H

#define SERVICE_VERSION             "3.0.0"
#define COOKIE_MAX_AGE              31536000
#define SESSION_MAX_AGE             2592000
#define TICKET_MAX_AGE              30
#define LOGIN_RETRY_DELAY           5
#define UPDATE_SESSION_INTERVAL     86400
#define REQUEST_TIMEOUT             5000

#include <QMetaEnum>
#include <QTcpServer>
#include <QWebSocket>
#include <QWebSocketServer>
#include "database.h"
#include "homed.h"

struct Ticket
{
    QString user;
    qint64 expire;
};

class Controller : public HOMEd
{
    Q_OBJECT

public:

    enum class Command
    {
        restartService,
        updateDashboards,
        updateIcons,
        updateNames
    };

    Controller(const QString &configFile);

    Q_ENUM(Command)

private:

    Database *m_database;

    QTcpServer *m_tcpServer;
    QWebSocketServer *m_webSocket;
    QTimer *m_timer;

    QMetaEnum m_commands;

    QString m_frontend, m_title;
    bool m_debug;

    QList <QString> m_retained, m_types;
    QMap <QString, QByteArray> m_messages;

    QList <QTcpSocket*> m_sockets;
    QMap <QWebSocket*, QList <QString>> m_clients;

    QMap <QString, Ticket> m_tickets;
    QMap <QString, qint64> m_retries;

    QString includeList(const QString &path, const QString &filter, const QString &tag);
    QString ticketUser(const QString &ticket);

    QVariant clientProperty(QWebSocket *client, const char *name);
    bool checkCode(const QString &secret, quint32 code);

    void httpResponse(QTcpSocket *socket, quint16 code, const QMap <QString, QString> &headers = QMap <QString, QString> (), const QByteArray &response = QByteArray());
    void fileResponse(QTcpSocket *socket, const QString &fileName);

    void errorResponse(QWebSocket *client, const QString &message = QString());
    void eventResponse(QWebSocket *client, const QString &event, const QString &user);

    void removeClient(QWebSocket *client);
    void closeSessions(const QString &user, const QString &token = QString());

public slots:

    void quit(void) override;

private slots:

    void mqttConnected(void) override;
    void mqttDisconnected(void) override;
    void mqttReceived(const QByteArray &message, const QMqttTopicName &topic) override;

    void socketConnected(void);
    void socketDisconnected(void);
    void readyRead(void);

    void clientConnected(void);
    void clientDisconnected(void);
    void textMessageReceived(const QString &message);

    void pingClients(void);

};

#endif
